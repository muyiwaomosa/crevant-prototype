// The avatar Edge Function's actions (Build 5.2b), with every outside call
// injected (database calls as the caller, database calls as the service
// role, Storage), so the safeguards can be tested.
//
// Authentication: the platform's gateway JWT check is OFF for this function
// (staging signs sessions with ES256 keys). Instead EVERY request is checked
// here, before anything else, with Supabase Auth itself (verifyUser): the
// token's signature (ES256, or the previous HS256 key), its expiry, and that
// its session still exists (signed-out or revoked sessions are refused, which
// the database alone would still accept until expiry).
//
// Authorization: then EVERY action asks the database, as the caller (their
// own token, with the project's publishable key), whether they may do it:
// membership, complete profile, limits, moderator. The database derives who
// they are from the token; this code never accepts a member id or a storage
// path from the browser. The service role is used only afterwards, for
// Storage and for the two service-only database steps, and only with paths
// the database handed out.
//
// Profile covers (SP-UX-001 UX-19, 20261231500000) use the same pipeline in
// their own private bucket (profile-covers): cover-upload (an exact 1500 x 600
// JPEG, re-encoded to at most 300 KB), cover-remove and cover-links. This
// code never deletes a cover file: the database queues replaced and removed
// covers, and the post-media drain deletes them (so a file a kept report
// holds is never lost).
import { checkHeader, COVER, ImageRejected, MAX_INPUT_BYTES, reencode } from './image.ts'

/** The two private buckets this function stores in, spelled out. */
export type Bucket = 'avatars' | 'profile-covers'

export type RpcResult = { ok: true; data: unknown } | { ok: false; status: number; code: string }

export interface Deps {
  /** Supabase Auth's verdict on the caller's token: valid signature, not expired, session still exists. */
  verifyUser(token: string, key: string | null): Promise<boolean>
  /** A database function called AS THE CALLER (their token, with the publishable key). */
  userRpc(token: string, fn: string, body: Record<string, unknown>, key: string | null): Promise<RpcResult>
  /** A service-only database function (svc_*). */
  serviceRpc(fn: string, body: Record<string, unknown>): Promise<RpcResult>
  /** Stores a file (never overwriting). bucket defaults to avatars. */
  upload(path: string, bytes: Uint8Array, bucket?: Bucket): Promise<boolean>
  /** Deletes picture files (the avatars bucket only: cover files are deleted by the post-media drain). */
  remove(paths: string[]): Promise<boolean>
  /** Signs links for paths; returns path -> link relative to /storage/v1, or null on failure. bucket defaults to avatars. */
  sign(paths: string[], seconds: number, bucket?: Bucket): Promise<Record<string, string> | null>
  /** Structured log line. Never pass ids, paths, tokens or image data. */
  log(event: string, detail?: Record<string, string | number | boolean>): void
}

const LINK_SECONDS = 3600
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
// Database codes a caller may see. Anything else becomes "unknown".
const KNOWN = new Set([
  'not_signed_in', 'no_pilot_access', 'profile_incomplete', 'rate_limited', 'not_moderator', 'not_found', 'not_open',
  'plan_expired', 'confirmation_mismatch', 'too_many', 'upload_expired', 'covers_unavailable', 'invalid_request',
])
const PICTURE_PATH = /^[0-9a-f-]{36}\/[0-9a-f-]{36}\.jpg$/

const json = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } })
const refuse = (r: { status: number; code: string }) => {
  const code = KNOWN.has(r.code) ? r.code : 'unknown'
  const status =
    code === 'not_signed_in' ? 401
    : code === 'no_pilot_access' || code === 'not_moderator' || code === 'covers_unavailable' ? 403
    : code === 'rate_limited' ? 429
    : r.status >= 500 ? 502 : 400
  return json(status, { error: code })
}

/** The caller's bearer token if it has the shape of a JWT, or null. Supabase Auth decides if it's valid. */
export function bearer(req: Request): string | null {
  const m = /^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/.exec(req.headers.get('authorization') ?? '')
  return m && m[1].length <= 4096 ? m[1] : null
}

/** The project's publishable key as the app sends it (public by design); anything else is ignored. */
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

async function readJson(req: Request): Promise<Record<string, unknown> | null> {
  const bytes = await readBody(req, 16_384)
  if (!bytes) return null
  try {
    const v = JSON.parse(new TextDecoder().decode(bytes))
    return v && typeof v === 'object' && !Array.isArray(v) ? v : null
  } catch {
    return null
  }
}

/** Records a file a failed step may have left behind, so the moderator's cleanup can remove it. */
async function orphan(deps: Deps, path: string, reason: string) {
  const r = await deps.serviceRpc('svc_avatar_orphan', { p_path: path, p_reason: reason })
  if (!r.ok) deps.log('orphan_not_recorded', { reason })
}

export async function handle(req: Request, action: string, deps: Deps): Promise<Response> {
  if (req.method !== 'POST') return json(405, { error: 'method_not_allowed' })
  const token = bearer(req)
  if (!token) return json(401, { error: 'not_signed_in' })
  const key = publishableKey(req)
  // Authentication first, for every action, before reading the body or touching anything.
  if (!(await deps.verifyUser(token, key))) return json(401, { error: 'not_signed_in' })
  const asCaller = (fn: string, body: Record<string, unknown>) => deps.userRpc(token, fn, body, key)

  if (action === 'upload') {
    const bytes = await readBody(req, MAX_INPUT_BYTES)
    if (!bytes) return json(413, { error: 'too_large' })
    // Cheap structural check first, so obviously wrong files don't count against the daily limit.
    try {
      checkHeader(bytes)
    } catch (e) {
      return json(422, { error: e instanceof ImageRejected ? e.code : 'not_jpeg' })
    }
    // 1. Authorization, as the caller: membership, complete profile, 10 a day. The database chooses the path.
    const begin = await asCaller('app_avatar_begin', {})
    if (!begin.ok) return refuse(begin)
    const path = typeof begin.data === 'string' && /^[0-9a-f-]{36}\/[0-9a-f-]{36}\.jpg$/.test(begin.data) ? begin.data : null
    if (!path) {
      deps.log('unexpected_begin_reply')
      return json(502, { error: 'unknown' })
    }
    // 2. Full decode under limits, then a fresh encode: the only bytes ever stored.
    let clean: Uint8Array
    try {
      clean = reencode(bytes)
    } catch (e) {
      // Nothing was stored; the unused authorisation simply expires after 15 minutes.
      return json(422, { error: e instanceof ImageRejected ? e.code : 'not_decodable' })
    }
    // 3. Store at the database's path (never overwriting).
    if (!(await deps.upload(path, clean))) {
      await orphan(deps, path, 'upload failed')
      deps.log('upload_failed')
      return json(502, { error: 'storage_unavailable' })
    }
    // 4. Make it current. The database re-checks membership at this moment and serialises per member.
    const commit = await deps.serviceRpc('svc_avatar_commit', { p_path: path })
    if (!commit.ok) {
      if (!(await deps.remove([path]))) await orphan(deps, path, 'commit refused and the new file could not be deleted')
      return refuse(commit)
    }
    // 5. Delete the previous file (its link stops working).
    const previous = typeof commit.data === 'string' ? commit.data : null
    if (previous && !(await deps.remove([previous]))) await orphan(deps, previous, 'replaced; delete failed')
    deps.log('avatar_set', { bytes: clean.length, replaced: previous !== null })
    return json(200, { ok: true })
  }

  if (action === 'remove') {
    const r = await asCaller('app_avatar_remove', {})
    if (!r.ok) return refuse(r)
    const previous = typeof r.data === 'string' ? r.data : null
    if (previous && !(await deps.remove([previous]))) await orphan(deps, previous, 'removed; delete failed')
    deps.log('avatar_removed', { had_picture: previous !== null })
    return json(200, { ok: true })
  }

  if (action === 'urls') {
    const body = await readJson(req)
    const ids = Array.isArray(body?.ids) ? (body!.ids as unknown[]) : null
    if (!ids || ids.length > 100 || !ids.every((x) => typeof x === 'string' && UUID.test(x))) return json(400, { error: 'invalid_request' })
    if (ids.length === 0) return json(200, { avatars: {} })
    // The database returns paths only for visible members (active, not hidden), and only to members.
    const r = await asCaller('app_avatars', { p_members: [...new Set(ids)] })
    if (!r.ok) return refuse(r)
    const rows = Array.isArray(r.data) ? (r.data as Array<{ id?: unknown; path?: unknown; updated_at?: unknown }>) : []
    const valid = rows.filter((x) => typeof x.id === 'string' && typeof x.path === 'string')
    if (valid.length === 0) return json(200, { avatars: {} })
    const links = await deps.sign(valid.map((x) => x.path as string), LINK_SECONDS)
    if (!links) return json(502, { error: 'storage_unavailable' })
    const avatars: Record<string, { url: string; updatedAt: string | null }> = {}
    for (const x of valid) {
      const url = links[x.path as string]
      if (url) avatars[x.id as string] = { url, updatedAt: typeof x.updated_at === 'string' ? x.updated_at : null }
    }
    return json(200, { avatars, expiresIn: LINK_SECONDS })
  }

  if (action === 'cleanup') {
    const body = await readJson(req)
    const plan = typeof body?.plan === 'string' && UUID.test(body.plan) ? body.plan : null
    const confirm = typeof body?.confirm === 'string' ? body.confirm : null
    if (!plan || !confirm) return json(400, { error: 'invalid_request' })
    // Moderator, same moderator's dry run, within 15 minutes, exact phrase; the
    // database rechecks every file and returns only those still safe to delete.
    const start = await asCaller('app_mod_storage_cleanup_start', { p_plan: plan, p_confirm: confirm })
    if (!start.ok) return refuse(start)
    const paths = (Array.isArray(start.data) ? start.data : []).filter((p): p is string => typeof p === 'string' && /^[0-9a-f-]{36}\/[0-9a-f-]{36}\.jpg$/.test(p))
    for (let i = 0; i < paths.length; i += 100) await deps.remove(paths.slice(i, i + 100))
    // The database records only files that are really gone.
    const finish = await asCaller('app_mod_storage_cleanup_finish', { p_plan: plan })
    if (!finish.ok) return refuse(finish)
    deps.log('storage_cleanup', { confirmed: paths.length, deleted: Number(finish.data) || 0 })
    return json(200, { deleted: Number(finish.data) || 0, confirmed: paths.length })
  }

  if (action === 'cover-upload') {
    const bytes = await readBody(req, MAX_INPUT_BYTES)
    if (!bytes) return json(413, { error: 'too_large' })
    // Cheap structural check first (an exact 1500 x 600 JPEG), so wrong files don't count against the daily limit.
    try {
      checkHeader(bytes, COVER)
    } catch (e) {
      return json(422, { error: e instanceof ImageRejected ? e.code : 'not_jpeg' })
    }
    // 1. Authorization, as the caller: membership, complete profile, the switch, 10 a day. The database chooses the path.
    const begin = await asCaller('app_cover_begin', {})
    if (!begin.ok) return refuse(begin)
    const path = typeof begin.data === 'string' && PICTURE_PATH.test(begin.data) ? begin.data : null
    if (!path) {
      deps.log('unexpected_cover_begin_reply')
      return json(502, { error: 'unknown' })
    }
    // 2. Full decode under limits, then a fresh encode of at most 300 KB: the only bytes ever stored.
    let clean: Uint8Array
    try {
      clean = reencode(bytes, COVER)
    } catch (e) {
      // Nothing was stored; the unused authorisation is closed by the drain after 24 hours.
      return json(422, { error: e instanceof ImageRejected ? e.code : 'not_decodable' })
    }
    // 3. Store at the database's path in the covers bucket (never overwriting).
    if (!(await deps.upload(path, clean, 'profile-covers'))) {
      await deps.serviceRpc('svc_cover_orphan', { p_path: path, p_reason: 'upload failed' })
      deps.log('cover_upload_failed')
      return json(502, { error: 'storage_unavailable' })
    }
    // 4. Make it current. The database re-checks membership and the switch now, and queues the previous file.
    const commit = await deps.serviceRpc('svc_cover_commit', { p_path: path })
    if (!commit.ok) {
      const queued = await deps.serviceRpc('svc_cover_orphan', { p_path: path, p_reason: 'commit refused' })
      if (!queued.ok) deps.log('cover_orphan_not_recorded')
      return refuse(commit)
    }
    deps.log('cover_set', { bytes: clean.length })
    return json(200, { ok: true })
  }

  if (action === 'cover-remove') {
    // The database removes the record and queues the file; nothing is deleted here.
    const r = await asCaller('app_cover_remove', {})
    if (!r.ok) return refuse(r)
    deps.log('cover_removed', { had_cover: r.data === true })
    return json(200, { ok: true, removed: r.data === true })
  }

  if (action === 'cover-links') {
    const body = await readJson(req)
    const ids = Array.isArray(body?.ids) ? (body!.ids as unknown[]) : null
    if (!ids || ids.length > 100 || !ids.every((x) => typeof x === 'string' && UUID.test(x))) return json(400, { error: 'invalid_request' })
    if (ids.length === 0) return json(200, { covers: {} })
    // The database returns covers only while the switch is on, only for visible members not hidden by moderation, only to members.
    const r = await asCaller('app_covers', { p_members: [...new Set(ids)] })
    if (!r.ok) return refuse(r)
    const rows = Array.isArray(r.data) ? (r.data as Array<{ id?: unknown; path?: unknown; focal_x?: unknown; focal_y?: unknown; updated_at?: unknown }>) : []
    const valid = rows.filter((x) => typeof x.id === 'string' && typeof x.path === 'string' && PICTURE_PATH.test(x.path))
    if (valid.length === 0) return json(200, { covers: {} })
    const links = await deps.sign(valid.map((x) => x.path as string), LINK_SECONDS, 'profile-covers')
    if (!links) return json(502, { error: 'storage_unavailable' })
    const focus = (v: unknown) => {
      const n = Number(v)
      return Number.isFinite(n) && n >= 0 && n <= 1 ? n : 0.5
    }
    const covers: Record<string, { url: string; focalX: number; focalY: number; updatedAt: string | null }> = {}
    for (const x of valid) {
      const url = links[x.path as string]
      if (url) covers[x.id as string] = { url, focalX: focus(x.focal_x), focalY: focus(x.focal_y), updatedAt: typeof x.updated_at === 'string' ? x.updated_at : null }
    }
    return json(200, { covers, expiresIn: LINK_SECONDS })
  }

  return json(404, { error: 'not_found' })
}
