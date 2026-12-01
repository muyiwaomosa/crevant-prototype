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
  for (const f of ['index.ts', 'handler.ts', 'image.ts']) {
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
  assert.deepEqual(envs, ['MEDIA_DRAIN_KEY', 'SUPABASE_ANON_KEY', 'SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_URL'])
  assert.match(read('supabase/config.toml'), /\[functions\.post-media\]\nverify_jwt = false/)
  assert.match(index, /fetch\(`\$\{url\}\/auth\/v1\/user`, \{ headers: \{ apikey: key \?\? anon, Authorization: `Bearer \$\{token\}` \} \}\)/)
  assert.match(index, /user\.aud === 'authenticated' && user\.role === 'authenticated'/)
  assert.match(index, /if \(drainKey\.length < 32 \|\| presented\.length !== drainKey\.length\) return false/)
  assert.match(index, /diff \|= drainKey\.charCodeAt\(i\) \^ presented\.charCodeAt\(i\)/, 'constant-time comparison')
  for (const p of ["'/object/post-photos'", '`/object/post-photos/${path}`', "'/object/sign/post-photos'"]) assert.ok(index.includes(p), p)
  // Video posts (20261213000000): the private post-videos bucket only, spelled out (signed upload tokens and header reads included).
  for (const p of ["'/object/post-videos'", '`/object/post-videos/${path}`', "'/object/sign/post-videos'", '`/object/upload/sign/post-videos/${path}`', '`/object/authenticated/post-videos/${path}`']) {
    assert.ok(index.includes(p), p)
  }
  assert.ok(!/`\/object\/[a-z/]*\$\{bucket\}/.test(index), 'no bucket name is put together from a variable')
  assert.ok(!/\/object\/(sign\/)?avatars/.test(index), 'never touches the avatars bucket')
})

test('every member action is authenticated first; only the drain uses the drain key instead', () => {
  const h = code(read(`${dir}/handler.ts`))
  const start = h.indexOf('export async function handle')
  const drainBlock = h.indexOf("if (action === 'drain')", start)
  const verify = h.indexOf('if (!(await deps.verifyUser(token, key))) return json(401', start)
  assert.ok(drainBlock > start && verify > drainBlock, 'the drain is handled before member authentication, and nothing else is')
  assert.match(h.slice(drainBlock, verify), /if \(!deps\.drainKeyMatches\(presented\)\) return json\(401/)
  for (const later of ["action === 'photo'", "action === 'links'", "action === 'cleanup'", "action === 'mod-photo'", "action === 'mod-drain'", "action === 'check'", 'readBody(req', 'readJson(req']) {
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
  for (const [action, check, privileged] of [['links', "'app_post_photos'", 'deps.sign('], ['cleanup', "'app_photo_status'", 'drain(deps'], ['mod-photo', "'app_mod_report_media'", 'deps.sign('], ['mod-drain', "'app_mod_media_status'", 'drain(deps'], ['check', "'app_is_founder'", 'makeVariants(']]) {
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
