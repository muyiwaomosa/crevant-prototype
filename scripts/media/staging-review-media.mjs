// Staging only: the generated pictures and videos of the SP-PRODUCT-005 review data (scripts/db/staging-review-data.sql),
// uploaded through the app's own Edge Functions as each review member, exactly as the app uploads them, so every server
// check runs (the picture's full decode and re-encode, the video's header, codec, size and duration, the member's limits
// and the switches). Run by .github/workflows/staging-review-data.yml after a seed, while the review accounts are open
// for this run (sign-in-open -v who=media, a password made for the run, closed again afterwards whatever happens).
//
//   STAGING_SUPABASE_PUBLISHABLE_KEY=sb_publishable_... STAGING_REVIEW_SIGN_IN_PASSWORD=... node scripts/media/staging-review-media.mjs
//   node scripts/media/staging-review-media.mjs --generate <empty dir>   (makes the files only, for the local test)
//
// What it makes, once (a re-run finds what is there and leaves it):
//   * a picture for every review member open for this run: an abstract gradient in the member's own colour, 512x512
//     JPEG, made here by ffmpeg (avatar/upload);
//   * Ada's video post: a 15 second 720x1280 test pattern with a tone (H.264 and AAC, made here by ffmpeg), its poster
//     frame, then the post (post-media/video-begin, the resumable upload to the token's path, video-verify,
//     video-poster, app_create_post);
//   * Dayo's recorded reaction to it: a 6 second clip shown alongside the original from 0:03, so Home shows the
//     reaction's picture in picture (the same upload steps, then app_create_sequenced_reaction).
// The files are made in a temporary folder and deleted at the end; none is ever committed or kept as an artifact.
//
// Safeguards: the project comes only from config/supabase-projects.json (the staging entry) and every request goes to
// that project's address only, never following a redirect; the publishable key and the password are never printed;
// the accounts are the registered review accounts on the reserved .invalid domain. A refusal that is the founder's
// setting (videos not open, a limit) is reported and skipped, never worked around.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// The members (registry label review-NN, the seed's slot) and their colours, as in the seed's cast.
export const MEMBERS = [
  [1, '#c2410c'], [2, '#7c3aed'], [3, '#0369a1'], [4, '#15803d'], [5, '#be185d'], [6, '#a16207'], [7, '#0f766e'], [8, '#4338ca'],
  [9, '#b91c1c'], [10, '#0e7490'], [11, '#9333ea'], [12, '#ea580c'], [13, '#4d7c0f'], [14, '#334155'], [15, '#475569'],
]
export const EMAIL = (slot) => `review-${String(slot).padStart(2, '0')}@sp005-review.invalid`
export const VIDEO_CAPTION = 'Jollof, start to finish, in fifteen seconds. Sound on for the sizzle.'
export const REACTION_CAPTION = 'Watching this between sets. That stir at 0:03 is the whole secret.'
export const CLIP_AT_MS = 3000
const ADA = 1
const DAYO = 4

/** The generated files: a picture per colour, the video, its poster, the clip and its poster. */
export function generate(dir) {
  const ff = (...args) => execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args], { stdio: ['ignore', 'ignore', 'pipe'] })
  const files = { avatars: {}, video: join(dir, 'video.mp4'), poster: join(dir, 'poster.jpg'), clip: join(dir, 'clip.mp4'), clipPoster: join(dir, 'clip-poster.jpg') }
  for (const [slot, hue] of MEMBERS) {
    const c0 = `0x${hue.slice(1)}`
    const out = join(dir, `avatar-${slot}.jpg`)
    // A soft two-colour gradient in the member's colour, a different angle for each member.
    ff('-f', 'lavfi', '-i', `gradients=s=512x512:c0=${c0}:c1=0xf8fafc:n=2:seed=${slot}:d=1`,
      '-frames:v', '1', '-pix_fmt', 'yuvj420p', '-q:v', '3', out)
    files.avatars[slot] = out
  }
  const video = (out, seconds, pattern, tone) => ff(
    '-f', 'lavfi', '-i', `${pattern}=size=720x1280:rate=30:duration=${seconds}`,
    '-f', 'lavfi', '-i', `sine=frequency=${tone}:duration=${seconds}`,
    '-c:v', 'libx264', '-profile:v', 'main', '-pix_fmt', 'yuv420p', '-preset', 'veryfast', '-crf', '28',
    '-c:a', 'aac', '-b:a', '96k', '-movflags', '+faststart', '-shortest', out)
  video(files.video, 15, 'testsrc2', 440)
  video(files.clip, 6, 'smptehdbars', 660)
  ff('-ss', '2', '-i', files.video, '-frames:v', '1', '-q:v', '4', files.poster)
  ff('-ss', '1', '-i', files.clip, '-frames:v', '1', '-q:v', '4', files.clipPoster)
  return files
}

/** The same request id on every run for the same thing (so a repeat is the same post, never a second one). */
export const requestId = (what) => {
  const h = createHash('md5').update(`sp005-review-media:${what}`).digest('hex')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
}

// Refusals that are the founder's settings or a member's limits: reported, never worked around.
const SETTING_REFUSALS = new Set(['videos_unavailable', 'video_limit', 'video_quota', 'storage_full', 'rate_limited', 'too_many',
  'no_pilot_access', 'profile_incomplete', 'feature_off', 'reactions_off', 'take_sequencing_off', 'not_open'])

async function main() {
  const fail = (msg) => {
    console.error(`REFUSED: ${msg}`)
    process.exit(1)
  }
  if (process.argv[2] === '--generate') {
    const dir = process.argv[3]
    if (!dir || readdirSync(dir).length) fail('--generate needs an empty folder')
    const f = generate(dir)
    console.log(JSON.stringify(f))
    return
  }

  const projects = JSON.parse(readFileSync(new URL('../../config/supabase-projects.json', import.meta.url), 'utf8'))
  const ref = projects.staging?.ref
  if (!/^[a-z0-9]{20}$/.test(ref ?? '') || [projects.production?.ref, projects.memberProduction?.ref].includes(ref)) fail('no staging project in config/supabase-projects.json')
  const HOST = `${ref}.supabase.co`
  const BASE = `https://${HOST}`
  const KEY = (process.env.STAGING_SUPABASE_PUBLISHABLE_KEY ?? '').trim()
  const PASSWORD = process.env.STAGING_REVIEW_SIGN_IN_PASSWORD ?? ''
  delete process.env.STAGING_SUPABASE_PUBLISHABLE_KEY
  delete process.env.STAGING_REVIEW_SIGN_IN_PASSWORD
  if (!/^sb_publishable_[A-Za-z0-9_-]{10,200}$/.test(KEY)) fail('STAGING_SUPABASE_PUBLISHABLE_KEY is not a publishable key (sb_publishable_...)')
  if (PASSWORD.length < 16) fail('STAGING_REVIEW_SIGN_IN_PASSWORD is not set (at least 16 characters)')

  // Every request: to the staging project's own address, https, never following a redirect.
  const call = async (path, init) => {
    const url = new URL(path, BASE)
    if (url.protocol !== 'https:' || url.host !== HOST) throw new Error('refused: a request outside the staging project')
    const res = await fetch(url, { ...init, redirect: 'error' })
    const text = await res.text()
    let body = null
    try { body = text ? JSON.parse(text) : null } catch { body = null }
    return { status: res.status, ok: res.ok, body, headers: res.headers }
  }
  const signIn = async (slot) => {
    const r = await call('/auth/v1/token?grant_type=password', {
      method: 'POST', headers: { apikey: KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ email: EMAIL(slot), password: PASSWORD }),
    })
    if (!r.ok || typeof r.body?.access_token !== 'string' || typeof r.body?.user?.id !== 'string') return null
    return { token: r.body.access_token, id: r.body.user.id }
  }
  const auth = (s, extra = {}) => ({ apikey: KEY, Authorization: `Bearer ${s.token}`, ...extra })
  const fn = (s, name, body, headers = { 'Content-Type': 'application/json' }) =>
    call(`/functions/v1/${name}`, { method: 'POST', headers: auth(s, headers), body: headers['Content-Type'] === 'application/json' ? JSON.stringify(body) : body })
  const rpc = (s, name, args) => call(`/rest/v1/rpc/${name}`, { method: 'POST', headers: auth(s, { 'Content-Type': 'application/json' }), body: JSON.stringify(args) })
  const codeOf = (r) => String(r.body?.error ?? r.body?.message ?? r.status)

  const notes = []
  let failures = 0
  const refused = (what, r) => {
    const code = codeOf(r)
    if (SETTING_REFUSALS.has(code)) notes.push(`${what}: not done, refused by a Staging setting or limit (${code})`)
    else { failures += 1; notes.push(`${what}: FAILED (${r.status} ${code})`) }
    return null
  }

  // One video through the app's steps: begin, the resumable upload, verify, the poster. Returns the upload id or null.
  const uploadVideo = async (s, what, file, poster, durationMs) => {
    const bytes = statSync(file).size
    const begin = await fn(s, 'post-media/video-begin', { bytes, durationMs, purpose: 'post' })
    if (!begin.ok) return refused(`${what} (begin)`, begin)
    const t = begin.body
    if (typeof t?.uploadId !== 'string' || typeof t?.token !== 'string' || typeof t?.path !== 'string' || t.bucket !== 'post-videos') {
      failures += 1
      notes.push(`${what}: FAILED (an unexpected begin reply)`)
      return null
    }
    const tus = { 'x-signature': t.token, 'Tus-Resumable': '1.0.0' }
    const meta = Object.entries({ bucketName: t.bucket, objectName: t.path, contentType: 'video/mp4', cacheControl: '3600' })
      .map(([k, v]) => `${k} ${Buffer.from(v).toString('base64')}`).join(',')
    const create = await call('/storage/v1/upload/resumable/sign', { method: 'POST', headers: { ...tus, 'Upload-Length': String(bytes), 'Upload-Metadata': meta } })
    const location = create.status === 201 ? create.headers.get('Location') : null
    if (!location || new URL(location, BASE).host !== HOST) return refused(`${what} (upload)`, create)
    const data = readFileSync(file)
    const chunk = Math.max(1, Number(t.chunkBytes) || 6 * 1024 * 1024)
    for (let offset = 0; offset < bytes;) {
      const r = await call(new URL(location, BASE).toString(), {
        method: 'PATCH', headers: { ...tus, 'Upload-Offset': String(offset), 'Content-Type': 'application/offset+octet-stream' }, body: data.subarray(offset, Math.min(bytes, offset + chunk)),
      })
      const next = Number(r.headers.get('Upload-Offset'))
      if (!(r.status === 204 || r.status === 200) || !(next > offset)) return refused(`${what} (upload)`, r)
      offset = next
    }
    const verify = await fn(s, 'post-media/video-verify', { uploadId: t.uploadId })
    if (!verify.ok || verify.body?.stored !== true) return refused(`${what} (verify)`, verify)
    const p = await fn(s, 'post-media/video-poster', readFileSync(poster), { 'Content-Type': 'image/jpeg', 'x-upload-id': t.uploadId })
    if (!p.ok) return refused(`${what} (poster)`, p)
    return t.uploadId
  }
  // The member's own live post with this caption (and, for a video post, a video), or null.
  const ownPost = async (s, caption, kind) => {
    const r = await rpc(s, 'app_member_posts', { p_member: s.id, p_before: null, p_limit: 50 })
    if (!r.ok || !Array.isArray(r.body)) return null
    const row = r.body.find((x) => x.body === caption && (!kind || x.media?.kind === kind))
    return row?.id ?? null
  }

  const dir = mkdtempSync(join(tmpdir(), 'sp005-review-media-'))
  try {
    const files = generate(dir)
    const sessions = {}
    let pictures = 0
    for (const [slot] of MEMBERS) {
      const s = await signIn(slot)
      const label = `review-${String(slot).padStart(2, '0')}`
      if (!s) {
        notes.push(`${label}: not open for this run (open for the hosted run or the founder, or not seeded); left as it is`)
        continue
      }
      sessions[slot] = s
      const have = await fn(s, 'avatar/urls', { ids: [s.id] })
      if (have.ok && have.body?.avatars?.[s.id]) {
        pictures += 1
        continue
      }
      const up = await fn(s, 'avatar/upload', readFileSync(files.avatars[slot]), { 'Content-Type': 'image/jpeg' })
      if (up.ok) pictures += 1
      else refused(`${label} picture`, up)
    }
    console.log(`pictures: ${pictures} of the ${Object.keys(sessions).length} review members open for this run have one`)

    let original = null
    const ada = sessions[ADA]
    if (!ada) notes.push('Ada\'s video post: not done (Ada is not open for this run)')
    else {
      original = await ownPost(ada, VIDEO_CAPTION, 'video')
      if (original) console.log('Ada\'s video post: already there')
      else {
        const upload = await uploadVideo(ada, 'Ada\'s video post', files.video, files.poster, 15000)
        if (upload) {
          const r = await rpc(ada, 'app_create_post', { p_body: VIDEO_CAPTION, p_request_id: requestId('video-post'), p_media: upload, p_media_description: 'A cooking video (a generated test pattern on Staging).' })
          if (r.ok && typeof r.body === 'string') { original = r.body; console.log('Ada\'s video post: published') }
          else refused('Ada\'s video post (publish)', r)
        }
      }
    }
    const dayo = sessions[DAYO]
    if (!original) notes.push('Dayo\'s recorded reaction: not done (no video post to react to)')
    else if (!dayo) notes.push('Dayo\'s recorded reaction: not done (Dayo is not open for this run)')
    else if (await ownPost(dayo, REACTION_CAPTION, null)) console.log('Dayo\'s recorded reaction: already there')
    else {
      const clip = await uploadVideo(dayo, 'Dayo\'s reaction clip', files.clip, files.clipPoster, 6000)
      if (clip) {
        const r = await rpc(dayo, 'app_create_sequenced_reaction', {
          p_original: original, p_body: REACTION_CAPTION, p_request_id: requestId('recorded-reaction'),
          p_segments: [{ placement: 'alongside', at_ms: CLIP_AT_MS, upload_id: clip }],
        })
        if (r.ok) console.log('Dayo\'s recorded reaction: published (picture in picture from 0:03)')
        else refused('Dayo\'s recorded reaction (publish)', r)
      }
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
  for (const n of notes) console.log(n)
  if (failures) fail(`${failures} upload step(s) failed (see above); nothing was worked around`)
}

if (import.meta.url === `file://${process.argv[1]}`) await main()
