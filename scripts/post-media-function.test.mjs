// Guards for the post-media Edge Function (Build 5.3; node --test, run by npm test).
//
// 1. Its jpeg-js is the same reviewed 0.4.4 code as the avatar function's.
// 2. The avatar function is unchanged by Build 5.3 (byte for byte).
// 3. The entry point serves only the staging project (or local Supabase),
//    verifies every member with Supabase Auth itself, and only the drain
//    key (compared in constant time) opens the scheduled drain.
// 4. The handler authenticates first, asks the database as the caller before
//    any privileged step, trusts no id or path from the browser, and keeps
//    the approved limits and the processing check's pass mark.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const root = new URL('..', import.meta.url).pathname
const read = (p) => readFileSync(join(root, p), 'utf8')
const code = (text) => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\s\/\/ .*$/gm, '')
const sha = (p) => createHash('sha256').update(readFileSync(join(root, p))).digest('hex')
const dir = 'supabase/functions/post-media'

test('the shared jpeg-js is byte for byte the avatar function\'s reviewed copy', () => {
  for (const f of ['decoder.js', 'encoder.js', 'LICENSE']) {
    assert.equal(sha(`supabase/functions/_shared/jpeg-js-0.4.4/${f}`), sha(`supabase/functions/avatar/vendor/jpeg-js-0.4.4/${f}`), f)
  }
})

test('the avatar function is unchanged by Build 5.3 (its entry point changed only for the Phase 1B-2 project policy, and all three files for profile covers, 20261231500000)', () => {
  // Profile covers (SP-UX-001 UX-19) were added to the avatar function on purpose: new routes and a size
  // parameter for the image checks; picture handling is unchanged (scripts/avatar-function.test.mjs).
  assert.deepEqual(
    Object.fromEntries(['handler.ts', 'image.ts', 'index.ts'].map((f) => [f, sha(`supabase/functions/avatar/${f}`)])),
    {
      'handler.ts': '41a488dcb9f480c6d6ed2e7a4af03ef8558d25008a9631e12b832ca7ce5006b0',
      'image.ts': 'a87688539368ff26eb377ca40caa7b71a6d295a24672cfdb1fa58eee8dffa462',
      'index.ts': '609621e2ebef3fecd3954b2812914fbedf7f4a6ebd24ec7d148a65a01175b176',
    },
  )
})

test('no remote or npm import', () => {
  for (const f of ['index.ts', 'handler.ts', 'image.ts', 'identity.ts']) {
    const imports = [...code(read(`${dir}/${f}`)).matchAll(/from\s+['"]([^'"]+)['"]/g)].map((m) => m[1])
    for (const i of imports) assert.ok(i.startsWith('./') || i.startsWith('../_shared/'), `${f} imports ${i}`)
  }
})

test('the entry point serves only the projects the shared policy allows, verifies members with Supabase Auth, and guards the drain key', () => {
  const index = code(read(`${dir}/index.ts`))
  assert.ok(!/'[a-z0-9]{20}'/.test(index), 'no project reference in the entry point (Phase 1B-2: ../_shared/policy.ts)')
  assert.ok(!/vercel\.app|splitpost\.ca/.test(index), 'no origin in the entry point')
  assert.match(index, /const configured = role !== null && anon !== '' && service !== ''/)
  assert.match(index, /corsHeaders\(role, req\.headers\.get\('origin'\)\)/)
  assert.match(index, /if \(!configured\) \{\s*return respond\(new Response\(JSON\.stringify\(\{ error: 'unavailable' \}\), \{ status: 503/)
  const envs = [...index.matchAll(/env\('([A-Z_]+)'\)/g)].map((m) => m[1]).sort()
  assert.deepEqual(envs, ['MEDIA_DRAIN_KEY', 'PRODUCTION_POSTER_BACKFILL_KEY', 'SAMPLE_MEDIA_KEY', 'SUPABASE_ANON_KEY', 'SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_URL'])
  assert.match(read('supabase/config.toml'), /\[functions\.post-media\]\nverify_jwt = false/)
  assert.match(index, /fetch\(`\$\{url\}\/auth\/v1\/user`, \{ headers: \{ apikey: key \?\? anon, Authorization: `Bearer \$\{token\}` \} \}\)/)
  assert.match(index, /user\.aud === 'authenticated' && user\.role === 'authenticated'/)
  // The drain key and the sample media key (20270125000000) share one constant-time comparison; a short or missing key never matches.
  assert.match(index, /if \(secret\.length < 32 \|\| presented\.length !== secret\.length\) return false/)
  assert.match(index, /diff \|= secret\.charCodeAt\(i\) \^ presented\.charCodeAt\(i\)/, 'constant-time comparison')
  assert.match(index, /drainKeyMatches: \(presented\) => keyMatches\(drainKey, presented\)/)
  assert.match(index, /sampleKeyMatches: \(presented\) => keyMatches\(sampleKey, presented\)/)
  for (const p of ["'/object/post-photos'", '`/object/post-photos/${path}`', "'/object/sign/post-photos'"]) assert.ok(index.includes(p), p)
  // Video posts (20261213000000): the private post-videos bucket only, spelled out (signed upload tokens and header reads included).
  for (const p of ["'/object/post-videos'", '`/object/post-videos/${path}`', "'/object/sign/post-videos'", '`/object/upload/sign/post-videos/${path}`', '`/object/authenticated/post-videos/${path}`']) {
    assert.ok(index.includes(p), p)
  }
  assert.ok(!/`\/object\/[a-z/]*\$\{bucket\}/.test(index), 'no bucket name is put together from a variable')
  // The ad-creatives bucket: only a signed upload of a new file for the founder, never overwriting, read or deleted.
  assert.deepEqual([...index.matchAll(/\/object\/[a-z/-]*ad-creatives[^'`]*/g)].map((m) => m[0]), ['/object/upload/sign/ad-creatives/${path}'])
  // The avatars bucket: only the sample route's upload of a new file at the database's path (20270125000000), never
  // overwriting, never a link, a read or a deletion.
  assert.deepEqual([...index.matchAll(/\/object\/[a-z/]*avatars[^'`]*/g)].map((m) => m[0]), ['/object/avatars/${path}'])
  const identity = index.slice(index.indexOf('async uploadIdentity('), index.indexOf('async uploadIdentity(') + 900)
  assert.match(identity, /method: 'POST', headers: \{ 'Content-Type': 'image\/jpeg', 'x-upsert': 'false'/)
})

test('every member action is authenticated first; only the drain uses the drain key instead', () => {
  const h = code(read(`${dir}/handler.ts`))
  const start = h.indexOf('export async function handle')
  const drainBlock = h.indexOf("if (action === 'drain')", start)
  const verify = h.indexOf('if (!(await deps.verifyUser(token, key))) return json(401', start)
  assert.ok(drainBlock > start && verify > drainBlock, 'the drain is handled before member authentication, and nothing else is')
  assert.match(h.slice(drainBlock, verify), /if \(!deps\.drainKeyMatches\(presented\)\) return json\(401/)
  // The sample route (20270125000000) is the other keyed route: the key is checked before anything else it does.
  const sampleBlock = h.indexOf("if (action === 'sample')", start)
  assert.ok(sampleBlock > drainBlock && sampleBlock < verify, 'the sample route is keyed, before member authentication')
  assert.match(h.slice(sampleBlock, verify), /^if \(action === 'sample'\) \{\s*if \(!deps\.sampleKeyMatches\(req\.headers\.get\('x-sample-media-key'\) \?\? ''\)\) return json\(401, \{ error: 'not_signed_in' \}\)\s*return await sampleUpload\(req, deps\)/)
  for (const later of ["action === 'comment-photo'", "action === 'comment-links'", "action === 'photo'", "action === 'links'", "action === 'cleanup'", "action === 'mod-photo'", "action === 'mod-take'", "action === 'mod-drain'", "action === 'ad-file'", "action === 'check'", 'readBody(req', 'readJson(req']) {
    assert.ok(h.indexOf(later, start) > verify, `${later} comes after authentication`)
  }
})

test('the database is asked as the caller before every privileged step; no id or path from the browser', () => {
  const all = code(read(`${dir}/handler.ts`))
  // Videos (20261213000000) are uploaded straight to Storage, so their later steps name the upload: the
  // database then answers only for the caller's own upload (app_video_upload_paths), before anything else.
  const videoAt = all.indexOf('async function handleVideo(')
  const h = all.slice(0, videoAt)
  const video = all.slice(videoAt)
  assert.ok(videoAt > 0, 'the video actions are in their own function')
  assert.ok(!/body\??\.(path|paths|user|userId|user_id|member|memberId|owner|upload|uploadId)\b/.test(h), 'no member id, upload id or path is read from the request')
  assert.ok(!/body\??\.(path|paths|user|userId|user_id|member|memberId|owner|upload)\b/.test(video), 'videos: no member id or path is read from the request')
  for (const route of ["action === 'video-verify'", "action === 'video-poster'", "action === 'video-test-link'"]) {
    const part = video.slice(video.indexOf(route))
    const own = part.indexOf('ownUpload(asCaller, id)')
    const firstStep = Math.min(...['deps.readRange', 'deps.upload', 'deps.sign', 'deps.serviceRpc'].map((s) => part.indexOf(s)).filter((i) => i >= 0))
    assert.ok(own > 0 && own < firstStep, `${route}: the caller's own upload is checked before any Storage or service step`)
  }
  assert.match(all, /asCaller\('app_video_upload_paths', \{ p_upload: id \}\)/)
  const begin = video.slice(video.indexOf("action === 'video-begin'"))
  assert.ok(begin.indexOf("asCaller('app_video_upload_begin'") < begin.indexOf('deps.signUpload'), 'the upload is authorised by the database before a token is issued')
  const photo = h.slice(h.indexOf("action === 'photo'"))
  const order = ['checkHeader(bytes)', "asCaller('app_photo_upload_begin'", 'makeVariants(bytes)', 'deps.upload(fullPath', "deps.serviceRpc('svc_photo_upload_stored'"]
  const at = order.map((s) => photo.indexOf(s))
  assert.ok(at.every((i) => i >= 0) && at.every((i, k) => k === 0 || i > at[k - 1]), `photo steps in order: ${at}`)
  for (const [action, check, privileged] of [['links', "'app_post_photos'", 'deps.sign('], ['cleanup', "'app_photo_status'", 'drain(deps'], ['mod-photo', "'app_mod_report_media'", 'deps.sign('], ['mod-take', "'app_mod_report_segments'", 'deps.sign('], ['mod-drain', "'app_mod_media_status'", 'drain(deps'], ['ad-file', "'app_is_founder'", 'deps.signAdUpload('], ['check', "'app_is_founder'", 'makeVariants(']]) {
    const block = h.slice(h.indexOf(`action === '${action}'`))
    assert.ok(block.indexOf(`asCaller(${check}`) >= 0 && block.indexOf(`asCaller(${check}`) < block.indexOf(privileged), `${action}: the caller's check comes first`)
  }
  assert.match(h, /export const CHECK_PASS_MS = 1000/)
  assert.match(h, /const LINK_SECONDS = 3600/)
  const image = code(read(`${dir}/image.ts`))
  for (const re of [/export const MAX_EDGE = 1600/, /export const FEED_EDGE = 800/, /export const MAX_INPUT_BYTES = 1_500_000/, /export const MAX_FULL_BYTES = 600 \* 1024/, /export const MAX_FEED_BYTES = 200 \* 1024/, /const QUALITIES = \[80, 70\]/, /maxResolutionInMP: 2\.6, maxMemoryUsageInMB: 64, tolerantDecoding: false/]) {
    assert.match(image, re)
  }
})

test('Splitpost v8.3 photos in comments (20270131980000): comment-photo asks the database first, then runs the photo steps unchanged; comment-links signs only what the database returns', () => {
  const all = code(read(`${dir}/handler.ts`))
  const h = all.slice(0, all.indexOf('async function handleVideo('))
  // comment-photo: the caller's gate, then the very same photo block (it sets action and falls through to it).
  const cp = h.slice(h.indexOf("if (action === 'comment-photo')"))
  const block = cp.slice(0, cp.indexOf("if (action === 'photo')"))
  assert.match(block, /^if \(action === 'comment-photo'\) \{\s*const ready = await asCaller\('app_comment_photo_ready', \{\}\)\s*if \(!ready\.ok\) return refuse\(ready\)\s*action = 'photo'\s*\}\s*$/)
  assert.ok(!/deps\.|readBody|readJson/.test(block), 'nothing is read or stored before the gate answers')
  assert.ok(h.indexOf("if (action === 'comment-photo')") < h.indexOf("if (action === 'photo')"), 'the gate comes just before the photo block')
  // comment-links: mirrors links (ids checked, the caller's read first, the photo pattern, an hour).
  const cl = h.slice(h.indexOf("if (action === 'comment-links')"))
  const links = cl.slice(0, cl.indexOf("if (action === 'cleanup')"))
  const inOrder = (s, parts) => parts.map((x) => s.indexOf(x)).every((i, k, a) => i >= 0 && (k === 0 || i > a[k - 1]))
  assert.ok(!/makeVariants|deps\.upload|deps\.serviceRpc|body\??\.(path|paths|user|upload)/.test(links), 'comment-links stores nothing, uses no service step and takes no path from the request')
  assert.ok(inOrder(links, ['ids.length > 100', "asCaller('app_comment_photos', { p_comments: [...new Set(ids)] })", 'PHOTO_PATH.test(x.full_path) && PHOTO_PATH.test(x.feed_path)', 'deps.sign(', 'LINK_SECONDS)']), 'comment-links steps in order')
  assert.match(h, /code === 'rate_limited' \|\| code === 'photo_limit' \|\| code === 'video_limit' \|\| code === 'comment_photo_limit' \? 429/)
})

test('SP-PRODUCT-007 poster backfill (20270130600000) needs no change here: the database decides which uploads take a poster', () => {
  const all = code(read(`${dir}/handler.ts`))
  const video = all.slice(all.indexOf('async function handleVideo('))
  const block = (route) => { const b = video.slice(video.indexOf(route)); return b.slice(0, b.indexOf('\n  if (action ===', 10)) }
  // video-poster: no status of its own; app_video_upload_paths answers (open uploads, and since 20270130600000 the
  // owner's posterless published video on a live post), the image goes through the photo checks, then only to the
  // path the database chose, and the service step records it once (it refuses a second poster).
  const poster = block("action === 'video-poster'")
  assert.ok(!/own\.status/.test(poster), 'video-poster leaves the status to the database')
  assert.match(poster, /makeVariants\(bytes\)/)
  assert.match(poster, /deps\.upload\(own\.poster_path, v\.feed, 'post-videos', 'image\/jpeg', true\)/)
  assert.match(poster, /deps\.serviceRpc\('svc_video_poster_stored', \{ p_upload: id, p_bytes: v\.feed\.length \}\)/)
  // The other two callers of app_video_upload_paths stay closed to a published video: video-test-link needs a stored
  // device test, and video-verify's only write is svc_video_upload_stored, which accepts a pending upload alone.
  assert.match(block("action === 'video-test-link'"), /own\.purpose !== 'device_test' \|\| own\.status !== 'stored'/)
  const sql = read('supabase/migrations/20261213000000_video_posts.sql')
  const stored = sql.slice(sql.indexOf('create function public.svc_video_upload_stored('))
  assert.match(stored.slice(0, stored.indexOf('$$;')), /u\.status <> 'pending' then\s+raise exception 'not_found'/)
  const failed = sql.slice(sql.indexOf('create or replace function public.svc_photo_upload_failed('))
  assert.match(failed.slice(0, failed.indexOf('$$;')), /where id = p_upload and status = 'pending'/)
})

test('SP-PRODUCT-007 posters for existing videos (20270130700000): Staging and local only, keyed, the database chooses every video and path', () => {
  const h = code(read(`${dir}/handler.ts`))
  const index = code(read(`${dir}/index.ts`))
  // Only staging and local Supabase: never member Production, whatever key it holds.
  assert.match(index, /posterBackfillAllowed: posterBackfillAllowedFor\(role\),/)
  assert.match(h, /export const posterBackfillAllowedFor = \(role: string \| null\): boolean => role === 'staging' \|\| role === 'local'/)
  const start = h.indexOf('export async function handle')
  const route = h.indexOf("if (action === 'poster-backfill')", start)
  const verify = h.indexOf('if (!(await deps.verifyUser(token, key))) return json(401', start)
  assert.ok(route > start && route < verify, 'the route is keyed, before member authentication')
  // The project check first, then the key, then the steps.
  // Not allowed (member Production): only the founder-authorised one-off run passes, else 404; the sample key is never read there.
  assert.match(h.slice(route, verify), /^if \(action === 'poster-backfill'\) \{\s*if \(deps\.posterBackfillAllowed !== true\) \{\s*if \(productionPosterBackfillRefusal\(req, deps\.productionPosterBackfill\)\) return json\(404, \{ error: 'not_found' \}\)\s*return await posterBackfill\(req, deps\)\s*\}\s*if \(!deps\.sampleKeyMatches\(req\.headers\.get\('x-sample-media-key'\) \?\? ''\)\) return json\(401, \{ error: 'not_signed_in' \}\)\s*return await posterBackfill\(req, deps\)/)
  // The member Production run: closed unless the founder's temporary key is set, only on member Production, a key of its
  // own (never the sample or drain key), the exact phrase naming this project, and the key in its own header.
  assert.match(index, /const productionPosterKey = env\('PRODUCTION_POSTER_BACKFILL_KEY'\)/)
  assert.match(index, /productionPosterBackfill: productionPosterBackfillFor\(role, projectRef, productionPosterKey, \[sampleKey, drainKey\], keyMatches\),/)
  assert.match(h, /if \(role !== 'member-production' \|\| !\/\^\[a-z0-9\]\{20\}\$\/\.test\(ref\) \|\| key\.length < 32\) return null/)
  assert.match(h, /if \(otherKeys\.some\(\(k\) => k !== '' && k === key\)\) return null/)
  assert.match(h, /export const productionPosterPhrase = \(ref: string\): string => `BACKFILL POSTERS ON \$\{ref\}`/)
  const refusal = h.slice(h.indexOf('export function productionPosterBackfillRefusal('))
  assert.match(refusal.slice(0, refusal.indexOf('\n}')), /if \(!open\) return true\s*if \(\(req\.headers\.get\('x-poster-backfill-confirm'\) \?\? ''\) !== productionPosterPhrase\(open\.ref\)\) return true\s*return !open\.keyMatches\(req\.headers\.get\(PRODUCTION_POSTER_KEY_HEADER\) \?\? ''\)/)
  assert.ok(!/sampleKeyMatches|x-sample-media-key/.test(refusal.slice(0, refusal.indexOf('\n}'))), 'the sample key is never read on member Production')
  // The poster key is read by no other route.
  assert.equal((index.match(/productionPosterKey/g) ?? []).length, 2)
  assert.equal((h.match(/deps\.productionPosterBackfill\b/g) ?? []).length, 1, 'read by the poster route only')
  const fn = h.slice(h.indexOf('export async function posterBackfill('))
  assert.ok(!/body\??\.|readJson\(/.test(fn), 'no JSON body: the frame only')
  assert.ok(!/userRpc|verifyUser/.test(fn), 'no member call')
  const store = fn.slice(fn.indexOf("step === 'store'"))
  const inOrder = (s, parts) => parts.map((x) => s.indexOf(x)).every((i, k, a) => i >= 0 && (k === 0 || i > a[k - 1]))
  assert.ok(inOrder(store, ['checkHeader(bytes)', "deps.serviceRpc('svc_videos_without_poster', { p_limit: 1, p_upload: id })", 'makeVariants(bytes)',
    "deps.upload(target.poster_path, v.feed, 'post-videos', 'image/jpeg', true)", "deps.serviceRpc('svc_video_poster_stored', { p_upload: id, p_bytes: v.feed.length })"]), 'store steps in order')
  // Only the video itself is signed, for ten minutes, in the post-videos bucket; nothing records a view or a play.
  assert.match(h, /export const POSTER_BACKFILL_LINK_SECONDS = 600/)
  assert.match(fn, /deps\.sign\(rows\.map\(\(x\) => x\.video_path\), POSTER_BACKFILL_LINK_SECONDS, 'post-videos'\)/)
  assert.ok(!/view|session|award|ledger|points/i.test(fn.replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '')), 'no view, session, award or ledger call')
  // Every path the route writes or signs passed the member file patterns and names the upload.
  assert.match(h, /\(x as PosterTarget\)\.poster_path\.endsWith\(`\$\{\(x as PosterTarget\)\.upload_id\}-poster\.jpg`\)/)
})

test('the drain deletes profile covers from their own bucket and never treats an unknown bucket as post-photos (20261231500000)', () => {
  const index = code(read(`${dir}/index.ts`))
  assert.ok(index.includes("'/object/profile-covers'"), 'covers are removed from their own bucket, spelled out')
  assert.match(index, /bucket === 'profile-covers' \? '\/object\/profile-covers' : null/)
  assert.match(index, /if \(!target\) return false/)
  const h = code(read(`${dir}/handler.ts`))
  assert.match(h, /export const DRAIN_BUCKETS: readonly DrainBucket\[\] = \['post-photos', 'post-videos', 'profile-covers'\]/)
  assert.match(h, /\(r\.bucket === 'profile-covers' && COVER_FILE\.test\(r\.path\)\)/)
  assert.match(h, /for \(const bucket of DRAIN_BUCKETS\)/)
})

test('the sample route (20270125000000) encodes before it stages anything, and the database chooses every path', () => {
  const h = code(read(`${dir}/handler.ts`))
  const fn = h.slice(h.indexOf('export async function sampleUpload('))
  assert.ok(fn.length > 0 && fn.indexOf('export async function sampleUpload(') === 0)
  assert.ok(!/body\??\.|readJson\(/.test(fn), 'no JSON body: the image only')
  assert.match(fn, /readBody\(req, kind === 'photo' \? MAX_INPUT_BYTES : IDENTITY_MAX_INPUT_BYTES\)/)
  const photo = fn.slice(0, fn.indexOf('const spec = kind'))
  const identity = fn.slice(fn.indexOf('const spec = kind'))
  const inOrder = (part, steps) => { const at = steps.map((x) => part.indexOf(x)); return at.every((i) => i >= 0) && at.every((i, k) => k === 0 || i > at[k - 1]) }
  assert.ok(inOrder(photo, ['makeVariants(bytes)', "deps.serviceRpc('svc_sample_photo_begin'", 'PHOTO_PATH.test(row.full_path)', 'deps.upload(row.full_path, v.full)', "deps.serviceRpc('svc_sample_photo_stored'"]), 'photo steps in order')
  assert.ok(inOrder(identity, ['reencode(bytes, spec)', "deps.serviceRpc('svc_sample_identity_begin'", 'IDENTITY_FILE.test(row.path)', 'deps.uploadIdentity(bucket, row.path, out)', "deps.serviceRpc('svc_sample_identity_stored'"]), 'picture and cover steps in order')
  assert.match(fn, /svc_sample_media_failed/)
  // The sha256 recorded is computed here from the stored bytes, never taken from the request.
  assert.match(fn, /const sha256 = await hex\(v\.full\)/)
  assert.match(fn, /const sha256 = await hex\(out\)/)
})

test('the sample route encodes pictures and covers with exactly the avatar function\'s reviewed code (20270125000000)', () => {
  // Same code once comments are set aside, except the jpeg-js import path (the shared copy, byte for byte the vendored one).
  const strip = (t) => code(t).replace(/\.\/vendor\/jpeg-js-0\.4\.4\//g, '../_shared/jpeg-js-0.4.4/').split('\n').map((l) => l.trimEnd()).filter((l) => l.trim() !== '').join('\n')
  assert.equal(strip(read(`${dir}/identity.ts`)), strip(read('supabase/functions/avatar/image.ts')))
  assert.match(code(read(`${dir}/handler.ts`)), /from '\.\/identity\.ts'/)
})
