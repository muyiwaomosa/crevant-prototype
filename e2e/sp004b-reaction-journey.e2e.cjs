// SP-PRODUCT-004B, the published reaction (founder decision, Dec 16, 2026), end to end on a LOCAL Supabase with real
// Auth, Storage, the post-media Edge function and the production security headers. The hosted Staging switches are
// never read or changed: this refuses anything but a local Supabase.
//
// The 004B reaction switches are recorded first, set on as the local founder (reason "Local e2e only: SP-PRODUCT-004B
// published reaction"), and ALWAYS put back as recorded at the end (finally); the run fails if any switch is not back.
//
//  1. Priya (creator) has a 12 second H.264 video post, sent through the real upload path.
//  2. Sam records a reaction to it in Chromium with its fake camera and microphone: he plays Priya's video to about
//     0:02 and pauses it, records with it paused, plays it again and records more, then previews and shares. Stored:
//     a 'pause' piece at about 0:02 and an 'alongside' piece after it; Priya stays the credited original creator.
//  3. Sam reloads, signs out and back in: his reaction is still there, both videos showing.
//  4. Vic (another account, following both) sees it on Home after a reload, at 360, 390, 430 and 1280 px, light and
//     dark: before Play, the original is the main picture (at least 75% of the frame) showing its own frame at the
//     moment the reaction begins (not playing, not muted-autoplaying), the reaction is the small window with its
//     picture; the small window stays inside the frame and clear of the credit and every control; no sideways
//     scrolling; WCAG 2.2 AA (axe) on the reaction.
//  5. Vic plays it: in step through pause, resume, seeking into the part where the original was paused and back into
//     the part where it played, and Watch again; both stay visible (the original's paused frame included); a tap on
//     the small window swaps them; Move puts it in another corner; full screen opens and Escape closes it.
//  6. Nothing earns: no viewing session for Vic or Sam, no "played" view of the original, no Connection Points for
//     watching, before or after Play.
//  7. SP-PRODUCT-007 Porcelain Create with Quick Picks (founder amendment, Dec 23, superseding "a tap on Create opens
//     the camera"): a tap on Create opens the Create a post sheet (Library, Photo, Video; no Text) and nothing else
//     happens; Photo asks for the camera inside its own tap and opens the full-screen camera; at 390 px four taps from
//     Home publish a photo (Create, Photo, Capture, Publish); at 320 and 360 px a video with the existing limit, Retake,
//     controls and Publish on screen, WCAG 2.2 AA, published through the real upload path; a refused camera or no
//     camera falls back to Create's choices (Try again where it helps, Choose from library, never on their own; no text
//     post); with live_camera or composer_v2 off, Create is today's composer (rollback).
// Run by scripts/e2e/auth-journey.sh. Needs ffmpeg.
const { chromium } = require('playwright')
const { execFileSync } = require('node:child_process')
const { mkdtempSync, readFileSync } = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { randomUUID } = require('node:crypto')

const env = (k) => {
  const v = process.env[k]
  if (!v) throw new Error(`Missing ${k}; run through scripts/e2e/auth-journey.sh`)
  return v
}
const APP = env('APP_URL')
const API = env('API_URL')
const DB = env('DB_URL')
const SERVICE = env('SERVICE_ROLE_KEY')
const PUB = env('PUBLISHABLE_KEY')
if (!/^http:\/\/(127\.0\.0\.1|localhost):/.test(API)) throw new Error('Refusing: not a local Supabase')
if (!/^postgres(ql)?:\/\/[^@]*@(127\.0\.0\.1|localhost):/.test(DB)) throw new Error('Refusing: not a local database')
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const vercel = JSON.parse(readFileSync(path.join(__dirname, '..', 'vercel.json'), 'utf8'))
const SECURITY_HEADERS = Object.fromEntries(
  vercel.headers.find((h) => h.source === '/(.*)').headers.map((h) => [h.key.toLowerCase(), h.value.replace(/https:\/\/[a-z0-9]+\.supabase\.co/g, API)]),
)
const AXE = readFileSync(path.join(__dirname, '..', 'node_modules', 'axe-core', 'axe.min.js'), 'utf8')
const RUN = String(Date.now()).slice(-7)
const PASSWORD = 'Sp004b-Reaction-Journey-42-pass'
const REASON = 'Local e2e only: SP-PRODUCT-004B published reaction'

// Everything a recorded, joined reaction needs, as the 004B release sets it.
const CONFIG = {
  design_v2: true,
  home_own_posts: true,
  reactions: true,
  take_v2: true,
  take_capture: true,
  take_sequencing: true,
  live_camera: true,
  composer_v2: true,
  video_autoplay: true,
  video_posts: true,
  video_playback: true,
}
const SWITCHES = Object.keys(CONFIG)
const ON_OFF = "case when enabled then 'on' else 'off' end"

let failures = 0
const check = (name, ok, detail = '') => {
  if (!ok) failures++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`)
}
const sql = (q) => execFileSync('psql', [DB, '-v', 'ON_ERROR_STOP=1', '-qAt', '-c', q]).toString().trim()
const adminHeaders = { apikey: SERVICE, Authorization: `Bearer ${SERVICE}`, 'Content-Type': 'application/json' }

async function createMember(tag, displayName) {
  const email = `s4b-${tag}-${RUN}@example.test`
  const r = await fetch(`${API}/auth/v1/admin/users`, { method: 'POST', headers: adminHeaders, body: JSON.stringify({ email, password: PASSWORD, email_confirm: true }) })
  const body = await r.json()
  if (!r.ok) throw new Error(`could not create ${email}: ${JSON.stringify(body)}`)
  sql(`select ops.grant_member_access('${body.id}', 'tester', 'sp004b-reaction-journey')`)
  sql(`update public.profiles set username = 's4b${tag}${RUN}', display_name = '${displayName}' where id = '${body.id}'`)
  sql(`insert into social.profile_details (user_id, onboarded_at) values ('${body.id}', now()) on conflict (user_id) do nothing`)
  return { id: body.id, email, name: displayName }
}
async function founderAccount() {
  let id = sql("select coalesce(founder_user_id::text, '') from ops.member_launch_settings")
  let email
  if (!id) {
    const f = await createMember('f', 'Fay Founder')
    id = f.id
    email = f.email
    sql(`select ops.set_launch_founder('sp004b-reaction-journey', '${id}', 'SET THE LAUNCH FOUNDER')`)
  } else {
    email = sql(`select email from auth.users where id = '${id}'`)
    const r = await fetch(`${API}/auth/v1/admin/users/${id}`, { method: 'PUT', headers: adminHeaders, body: JSON.stringify({ password: PASSWORD }) })
    if (!r.ok) throw new Error('could not set the founder password')
  }
  sql(`select ops.grant_member_access('${id}', 'founder', 'sp004b-reaction-journey')`)
  sql(`insert into social.profile_details (user_id, onboarded_at) values ('${id}', now()) on conflict (user_id) do nothing`)
  return { id, email }
}
async function tokenFor(email) {
  const r = await fetch(`${API}/auth/v1/token?grant_type=password`, { method: 'POST', headers: { apikey: PUB, 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: PASSWORD }) })
  const body = await r.json()
  if (!body.access_token) throw new Error(`no session for ${email}`)
  return body.access_token
}
async function rpc(token, fn, args = {}) {
  const r = await fetch(`${API}/rest/v1/rpc/${fn}`, { method: 'POST', headers: { apikey: PUB, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(args) })
  const text = await r.text()
  let body = null
  try {
    body = text ? JSON.parse(text) : null
  } catch {
    body = text
  }
  return { status: r.status, body, text }
}
const media = (token, route, body) =>
  fetch(`${API}/functions/v1/post-media/${route}`, { method: 'POST', headers: { apikey: PUB, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) })

// A switch set as the founder sets it; a switch the founder function does not cover is set and recorded directly, as
// the video and publishing journeys do on this local database.
async function setSwitch(tF, feature, on) {
  const r = await rpc(tF, 'app_founder_set_switch', { p_feature: feature, p_enabled: on, p_reason: REASON })
  if (r.status < 300) return
  sql(`update ops.feature_switches set enabled = ${on}, updated_at = now(), updated_by = 'journey' where feature = '${feature}';
       insert into ops.feature_switch_events (feature, enabled, reason, changed_by) values ('${feature}', ${on}, '${REASON}', 'journey')`)
}
const switchStates = () => {
  const rows = sql(`select feature || '=' || ${ON_OFF} from ops.feature_switches where feature in (${SWITCHES.map((s) => `'${s}'`).join(', ')})`).split('\n').filter(Boolean)
  return Object.fromEntries(rows.map((r) => r.split('=')).map(([k, v]) => [k, v === 'on']))
}

/** A 12 second 720 x 1280 H.264 clip with sound, sent as it is. */
function originalFixture() {
  const out = path.join(mkdtempSync(path.join(os.tmpdir(), 's4b-')), 'original-12s.mp4')
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=720x1280:rate=30', '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=44100', '-t', '12',
    '-c:v', 'libx264', '-profile:v', 'main', '-pix_fmt', 'yuv420p', '-b:v', '1500k', '-c:a', 'aac', '-b:a', '96k', '-movflags', '+faststart', out])
  return out
}
/** Priya's video post, through the real upload path (begin, resumable upload, the server's check, publish). */
async function publishVideo(token, file, body) {
  const bytes = readFileSync(file)
  const begin = await media(token, 'video-begin', { bytes: bytes.length, durationMs: 12000, purpose: 'post' })
  const ticket = await begin.json()
  if (!begin.ok) throw new Error(`video-begin: ${begin.status} ${JSON.stringify(ticket)}`)
  const md = (o) => Object.entries(o).map(([k, v]) => `${k} ${Buffer.from(v).toString('base64')}`).join(',')
  const create = await fetch(`${API}/storage/v1/upload/resumable/sign`, {
    method: 'POST',
    headers: { 'x-signature': ticket.token, 'Tus-Resumable': '1.0.0', 'Upload-Length': String(bytes.length), 'Upload-Metadata': md({ bucketName: 'post-videos', objectName: ticket.path, contentType: 'video/mp4' }) },
  })
  if (create.status !== 201) throw new Error(`upload create: ${create.status}`)
  const patch = await fetch(create.headers.get('location'), { method: 'PATCH', headers: { 'x-signature': ticket.token, 'Tus-Resumable': '1.0.0', 'Upload-Offset': '0', 'Content-Type': 'application/offset+octet-stream' }, body: bytes })
  if (patch.status !== 204) throw new Error(`upload patch: ${patch.status}`)
  const verify = await media(token, 'video-verify', { uploadId: ticket.uploadId })
  if (!verify.ok) throw new Error(`video-verify: ${verify.status} ${await verify.text()}`)
  const r = await rpc(token, 'app_create_post', { p_body: body, p_request_id: randomUUID(), p_media: ticket.uploadId, p_media_description: null })
  if (r.status >= 300) throw new Error(`app_create_post: ${r.status} ${r.text.slice(0, 200)}`)
  return typeof r.body === 'string' ? r.body : r.body?.id ?? r.body
}

async function axe(page, selector) {
  await page.evaluate(AXE)
  return page.evaluate(
    async (sel) => (await window.axe.run(document.querySelector(sel) || document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] })).violations.map((v) => `${v.id} x${v.nodes.length}`),
    selector,
  )
}
const csp = []
const consoleErrors = []
async function newContext(browser, { colorScheme = 'light', viewport = { width: 390, height: 844 }, camera = false } = {}) {
  const ctx = await browser.newContext({ viewport, colorScheme, reducedMotion: 'reduce', permissions: camera ? ['camera', 'microphone'] : [] })
  await ctx.route(`${APP}/**`, async (route) => {
    if (route.request().resourceType() !== 'document') return route.continue()
    try {
      const res = await route.fetch()
      const headers = { ...res.headers() }
      if ((headers['content-type'] || '').includes('text/html')) Object.assign(headers, SECURITY_HEADERS)
      await route.fulfill({ response: res, headers })
    } catch (e) {
      if (!/disposed|closed|Target page|Route is already handled/i.test(String(e && e.message))) throw e
    }
  })
  ctx.on('console', (m) => {
    if (/Content Security Policy/i.test(m.text())) csp.push(m.text())
    if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) consoleErrors.push(m.text())
  })
  return ctx
}
async function homeLoaded(page) {
  await page.locator('[data-testid="home-feed"][data-loaded="true"]').waitFor({ timeout: 30000 })
}
async function signIn(page, email) {
  await page.goto(`${APP}/sign-in?next=%2Fapp`)
  await page.getByLabel('Email address', { exact: true }).fill(email)
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(`${APP}/app`)
  const skip = page.getByRole('button', { name: 'Skip for now' }).first()
  const home = page.locator('[data-testid="home-feed"][data-loaded="true"]')
  await Promise.race([skip.waitFor({ timeout: 30000 }), home.waitFor({ timeout: 30000 })])
  if (await skip.isVisible().catch(() => false)) {
    await skip.click()
    await page.getByRole('heading', { name: 'Discover', level: 1 }).waitFor()
    await page.goto(`${APP}/app`)
  }
  await homeLoaded(page)
}
async function signOut(page) {
  await page.goto(`${APP}/app/account`)
  await page.getByRole('button', { name: 'Sign out', exact: true }).click()
  await page.waitForURL(`${APP}/sign-in`)
}
const cardFor = (page, postId) => page.getByTestId('post').filter({ has: page.locator(`[data-testid="post-permalink"][href="/app/post/${postId}"]`) })
async function until(fn, ms = 15000) {
  const end = Date.now() + ms
  for (;;) {
    const v = await fn()
    if (v) return v
    if (Date.now() > end) return v
    await sleep(200)
  }
}

// The reaction's state as the viewer sees it: both videos, where they are, and what they're doing.
const playerState = (player) =>
  player.evaluate((p) => {
    const box = (el) => {
      if (!el) return null
      const r = el.getBoundingClientRect()
      return { x: r.left, y: r.top, w: r.width, h: r.height }
    }
    const v = (el) => el && { paused: el.paused, t: el.currentTime, ready: el.readyState, vw: el.videoWidth, src: el.currentSrc || el.getAttribute('src') || '', muted: el.muted, poster: el.getAttribute('poster'), visible: getComputedStyle(el).visibility !== 'hidden' && getComputedStyle(el).display !== 'none' }
    const orig = p.querySelector('[data-testid="reaction-original-video"]')
    const clip = p.querySelector('[data-testid="reaction-clip"][data-active]') || p.querySelector('[data-testid="reaction-clip"]')
    return {
      state: p.dataset.state,
      primary: p.dataset.primary,
      expanded: p.dataset.expanded !== undefined,
      corner: p.dataset.corner,
      segment: Number(p.dataset.segment),
      startMs: Number(orig?.dataset.startMs ?? 0),
      orig: v(orig),
      clip: v(clip),
      frame: box(p.querySelector('[data-testid="reaction-frame"]')),
      original: box(p.querySelector('[data-testid="reaction-original"]')),
      own: box(p.querySelector('[data-testid="reaction-own"]')),
      credit: box(p.querySelector('[data-testid="reaction-original-credit"]')),
      play: box(p.querySelector('[data-testid="reaction-play"]') || p.querySelector('[data-testid="reaction-replay"]')),
      controls: ['reaction-toggle', 'reaction-scrubber', 'reaction-expand'].map((id) => box(p.querySelector(`[data-testid="${id}"]`))),
    }
  })
const overlaps = (a, b) => !!a && !!b && a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
const inside = (a, f) => !!a && !!f && a.x >= f.x - 0.5 && a.y >= f.y - 0.5 && a.x + a.w <= f.x + f.w + 0.5 && a.y + a.h <= f.y + f.h + 0.5
const near = (a, b, tol = 0.6) => Math.abs(a - b) <= tol

;(async () => {
  const browser = await chromium.launch({
    args: [
      '--disable-features=LocalNetworkAccessChecks,BlockInsecurePrivateNetworkRequests,PrivateNetworkAccessSendPreflights',
      '--use-fake-device-for-media-stream',
      '--use-fake-ui-for-media-stream',
      '--autoplay-policy=no-user-gesture-required',
    ],
  })
  let recorded = null
  let tF = null
  try {
    // 0. Record each switch, then turn the reaction switches on as the local founder.
    const found = switchStates()
    const missing = SWITCHES.filter((s) => !(s in found))
    if (missing.length) throw new Error(`switches missing on this database: ${missing.join(', ')}`)
    recorded = found
    console.log(`Recorded: ${SWITCHES.map((s) => `${s}=${recorded[s] ? 'on' : 'off'}`).join(', ')}`)
    const f = await founderAccount()
    tF = await tokenFor(f.email)
    for (const s of SWITCHES) if (recorded[s] !== CONFIG[s]) await setSwitch(tF, s, CONFIG[s])
    const set = switchStates()
    check('the 004B reaction switches are on, on the local database only (founder, with the reason)', SWITCHES.every((s) => set[s] === CONFIG[s]), JSON.stringify(set))

    // 1. The members and Priya's video.
    const P = await createMember('p', 'Priya Nair')
    const S = await createMember('s', 'Sam Moreau')
    const V = await createMember('v', 'Vic Viewer')
    for (const [a, b] of [[S, P], [V, P], [V, S]]) sql(`insert into social.follows (follower_id, creator_id) values ('${a.id}', '${b.id}') on conflict do nothing`)
    const tP = await tokenFor(P.email)
    const originalId = await publishVideo(tP, originalFixture(), `Third attempt at the focaccia ${RUN}`)
    const row = sql(`select u.status || ' ' || round(u.duration_ms / 1000.0) from social.post_media m join social.media_uploads u on u.id = m.upload_id where m.post_id = '${originalId}'`)
    check("1. Priya's 12 second video post is published through the real upload path", row === 'published 12', row)

    // 2. Sam records a reaction with the fake camera.
    let takeId = null
    {
      const ctx = await newContext(browser, { camera: true })
      const page = await ctx.newPage()
      await signIn(page, S.email)
      await page.goto(`${APP}/app/post/${originalId}`)
      const react = page.getByTestId('add-take').first()
      await react.waitFor({ timeout: 30000 })
      await react.click()
      const recorder = page.getByTestId('reaction-recorder')
      await recorder.waitFor({ timeout: 30000 })
      await until(async () => (await recorder.getAttribute('data-phase')) === 'ready', 30000)
      check('2. React to this opens the recorder with the (fake) camera', (await recorder.getAttribute('data-phase')) === 'ready')
      // Priya's video to about 0:02, then paused.
      const pipVideo = page.getByTestId('reaction-pip-video')
      await page.getByRole('button', { name: "Play Priya's video" }).click()
      await until(() => pipVideo.evaluate((v) => v.currentTime >= 2), 20000)
      await page.getByRole('button', { name: "Pause Priya's video" }).click()
      const pausedAt = await pipVideo.evaluate((v) => v.currentTime)
      // Record with it paused, then with it playing.
      await page.getByRole('button', { name: 'Start recording' }).click()
      await sleep(2500)
      await page.getByRole('button', { name: 'Pause recording' }).click()
      await until(async () => (await recorder.getAttribute('data-phase')) === 'paused')
      await page.getByRole('button', { name: "Play Priya's video" }).click()
      await page.getByRole('button', { name: 'Resume recording' }).click()
      await sleep(2500)
      await page.getByRole('button', { name: 'Pause recording' }).click()
      await until(async () => (await recorder.getAttribute('data-phase')) === 'paused')
      await page.getByRole('button', { name: 'Done, preview your reaction' }).click()
      const preview = page.getByTestId('reaction-preview')
      await preview.waitFor({ timeout: 30000 })
      const pv = await playerState(preview.getByTestId('reaction-player'))
      check('the preview shows the original as the main picture and the reaction in the small window', pv.primary === 'original' && pv.own && pv.original && pv.own.w < pv.original.w, JSON.stringify({ primary: pv.primary, own: pv.own, original: pv.original }))
      await preview.getByLabel('Caption').fill(`Too tight! ${RUN}`)
      await page.getByRole('button', { name: 'Share reaction' }).click()
      // The 004B flow confirms with "Reaction shared" (src/app/pages.tsx reactionShared); "Your reaction is live!" is the
      // take_v2-off screen's wording. Shown only once the server has stored the reaction.
      await page.getByText('Reaction shared', { exact: true }).waitFor({ timeout: 120000 })
      check('the share is confirmed with "Reaction shared" and its "View your reaction" action', await page.getByRole('button', { name: 'View your reaction' }).isVisible())
      takeId = sql(`select post_id from social.reactions where reactor_id = '${S.id}' and original_post_id = '${originalId}'`)
      const pieces = sql(`select string_agg(placement || ':' || coalesce(at_ms::text, '-'), ',' order by position) from social.take_segments where take_id = '${takeId}'`)
      const [first, second] = pieces.split(',')
      const at0 = Number((first || '').split(':')[1])
      check("stored: a 'pause' piece where Priya's video was paused, then an 'alongside' piece",
        /^pause:\d+$/.test(first || '') && /^alongside:\d+$/.test(second || '') && Math.abs(at0 / 1000 - pausedAt) < 0.6, `${pieces}; paused at ${pausedAt.toFixed(2)} s`)
      check('Priya stays the credited original creator (persistent attribution, unchanged)', sql(`select original_creator_id from social.reactions where post_id = '${takeId}'`) === P.id)

      // 3. Persistence for Sam: reload, then sign out and back in.
      for (const step of ['after a reload', 'after signing out and back in']) {
        if (step.startsWith('after signing')) {
          await signOut(page)
          await signIn(page, S.email)
          // As after the reload: Home has finished loading before the card is looked for.
          await homeLoaded(page)
        } else {
          await page.goto(`${APP}/app`)
          await homeLoaded(page)
          await page.reload()
          await homeLoaded(page)
        }
        const mine = cardFor(page, takeId).first()
        await mine.waitFor({ timeout: 30000 }).catch(() => {})
        const player = mine.getByTestId('reaction-player')
        // Switches are read once per sign-in and count as off until they answer (FA-05), so straight after signing in
        // Home can show the card in the earlier layout for a moment before the player replaces it.
        await player.waitFor({ timeout: 30000 }).catch(() => {})
        const ok = (await player.count()) === 1
        const st = ok ? await until(async () => {
          const s = await playerState(player)
          return s.orig && s.orig.src && s.clip && s.clip.src ? s : null
        }, 20000) : null
        check(`3. Sam's reaction is on his Home ${step}, both videos showing (original main, reaction small)`, !!st && st.primary === 'original' && st.state === 'ready', JSON.stringify(st && { primary: st.primary, state: st.state }))
      }
      await ctx.close()
    }

    // 4 and 5. Vic, another account, after a reload, at every width, light and dark.
    const sessionsBefore = sql(`select count(*) from sim.video_sessions where member_id in ('${V.id}', '${S.id}') and post_id in ('${originalId}', '${takeId}')`)
    for (const colorScheme of ['light', 'dark']) {
      for (const width of [360, 390, 430, 1280]) {
        const ctx = await newContext(browser, { colorScheme, viewport: { width, height: width > 900 ? 900 : 800 } })
        const page = await ctx.newPage()
        await signIn(page, V.email)
        await page.reload()
        await homeLoaded(page)
        const card = cardFor(page, takeId).first()
        await card.waitFor({ timeout: 30000 })
        await card.scrollIntoViewIfNeeded()
        const player = card.getByTestId('reaction-player')
        const label = `${colorScheme}, ${width} px`
        // Before Play: the original's frame at the moment the reaction begins, and the reaction's picture.
        const st = await until(async () => {
          const s = await playerState(player)
          return s.orig && s.orig.ready >= 2 && s.orig.vw > 0 && s.clip && s.clip.src ? s : null
        }, 30000)
        const s0 = st || (await playerState(player))
        check(`4. ${label}: before Play both show, nothing plays`, !!st && s0.state === 'ready' && s0.orig.paused && s0.clip.paused && s0.orig.visible && s0.clip.visible, JSON.stringify({ state: s0.state, orig: s0.orig && { ...s0.orig, src: undefined }, clip: s0.clip && { ...s0.clip, src: undefined } }))
        check(`4. ${label}: the original shows its own frame where the reaction begins (${(s0.startMs / 1000).toFixed(1)} s)`, s0.startMs > 0 && near(s0.orig.t, s0.startMs / 1000) && /#t=/.test(s0.orig.src), `t=${s0.orig && s0.orig.t}`)
        const area = s0.frame.w * s0.frame.h
        const ownArea = s0.own.w * s0.own.h
        check(`4. ${label}: the original is the main picture (at least 75% of the frame)`, s0.primary === 'original' && near(s0.original.w, s0.frame.w, 1) && (area - ownArea) / area >= 0.75, `${Math.round(((area - ownArea) / area) * 100)}%`)
        check(`4. ${label}: the small window stays inside the frame, clear of the credit, Play and every control`,
          inside(s0.own, s0.frame) && !overlaps(s0.own, s0.credit) && !overlaps(s0.own, s0.play) && s0.controls.every((c) => c && !overlaps(s0.own, c) && !inside(c, s0.frame)),
          JSON.stringify({ own: s0.own, credit: s0.credit, play: s0.play }))
        check(`4. ${label}: every control is at least 44 px`, s0.controls.every((c) => c && c.h >= 44) && s0.play && s0.play.w >= 44)
        const sideways = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
        check(`4. ${label}: no sideways scrolling`, sideways <= 0, `${sideways}px`)
        const v = await axe(page, `[data-testid="recorded-reaction"]`)
        check(`4. ${label}: the reaction meets WCAG 2.2 AA (axe)`, v.length === 0, v.join(', '))
        check(`4. ${label}: the credit and the link to the original`, (await card.getByTestId('reaction-original-credit').innerText()).includes('Priya Nair') && (await card.locator(`a[href="/app/post/${originalId}"]`).count()) >= 1)
        await sleep(1500)
        check(`4. ${label}: still not playing after a moment in view (no autoplay)`, (await playerState(player)).state === 'ready' && (await playerState(player)).orig.paused)

        // 5. Playback, once (light, 390 px): sync, swap, move, full screen.
        if (colorScheme === 'light' && width === 390) {
          await player.getByRole('button', { name: /^Play Sam Moreau's reaction/ }).click()
          await until(async () => (await playerState(player)).state === 'playing')
          await sleep(1200)
          let s = await playerState(player)
          check("5. playing: in the paused part the reaction plays and the original holds its frame, still on screen",
            s.segment === 0 && !s.clip.paused && s.orig.paused && near(s.orig.t, s.startMs / 1000) && s.orig.vw > 0 && s.original.w > 0, JSON.stringify({ seg: s.segment, clip: s.clip.paused, orig: s.orig.paused, t: s.orig.t }))
          await player.getByRole('button', { name: 'Pause reaction' }).click()
          s = await playerState(player)
          check('5. Pause stops both', s.state === 'paused' && s.clip.paused && s.orig.paused)
          await player.getByRole('button', { name: 'Resume reaction' }).click()
          await sleep(600)
          s = await playerState(player)
          check('5. Resume plays the reaction on, the original still held (as it was while recording)', s.state === 'playing' && !s.clip.paused && s.orig.paused)
          // Seek into the part where Priya's video played: it plays from where it was, in step.
          const seg1 = Number(sql(`select coalesce(sum(duration_ms), 0) from social.take_segments where take_id = '${takeId}' and position = 1`))
          const at1 = Number(sql(`select at_ms from social.take_segments where take_id = '${takeId}' and position = 2`))
          const target = Math.ceil((seg1 + 1000) / 1000) * 1000
          await player.getByTestId('reaction-scrubber').evaluate((el, value) => {
            const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
            set.call(el, String(value))
            el.dispatchEvent(new Event('input', { bubbles: true }))
            el.dispatchEvent(new Event('change', { bubbles: true }))
          }, target)
          await sleep(800)
          s = await playerState(player)
          const want = (at1 + (target - seg1)) / 1000
          check('5. seeking into the part where the original played: it plays, in step', s.segment === 1 && !s.orig.paused && Math.abs(s.orig.t - want) < 1.2, `t=${s.orig.t.toFixed(2)}, expected about ${want.toFixed(2)}`)
          // Swap, and back: both stay visible, in step.
          await player.getByRole('button', { name: "Show Sam Moreau's reaction larger" }).click()
          s = await playerState(player)
          check('5. a tap on the small window swaps them (reaction main, original small), both visible', s.primary === 'reaction' && s.original.w < s.own.w && s.orig.vw > 0 && s.state === 'playing')
          await player.getByRole('button', { name: "Show Priya Nair's video larger" }).click()
          check('5. and back', (await playerState(player)).primary === 'original')
          // Move, from the keyboard.
          await player.getByRole('button', { name: "Move Sam Moreau's reaction" }).focus()
          await page.keyboard.press('Enter')
          await page.getByRole('menuitem', { name: 'Move to top left' }).waitFor()
          await page.keyboard.press('Enter')
          s = await playerState(player)
          check('5. Move (keyboard) puts the small window in the top left, clear of the credit', s.corner === 'top-left' && !overlaps(s.own, s.credit), JSON.stringify({ corner: s.corner }))
          // Full screen, then Escape.
          await player.getByRole('button', { name: 'Full screen' }).click()
          s = await playerState(player)
          const vp = page.viewportSize()
          check('5. full screen fills the screen, both visible', s.expanded && s.frame.w >= vp.width - 40 && s.own.w > 0 && s.original.w > 0)
          await page.keyboard.press('Escape')
          check('5. Escape closes full screen', !(await playerState(player)).expanded)
          // The end, then Watch again from the start, in step.
          const total = Number(sql(`select sum(duration_ms) from social.take_segments where take_id = '${takeId}'`))
          await player.getByTestId('reaction-scrubber').evaluate((el, value) => {
            const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
            set.call(el, String(value))
            el.dispatchEvent(new Event('input', { bubbles: true }))
            el.dispatchEvent(new Event('change', { bubbles: true }))
          }, Math.max(0, Math.floor((total - 700) / 1000) * 1000))
          // The clips are short, so the reaction may already have played to its end during the swap, move and full
          // screen steps; a scrub then leaves it paused at the new moment (as it should), so it is resumed from there.
          if ((await playerState(player)).state !== 'playing') await player.getByRole('button', { name: 'Resume reaction' }).click()
          await until(async () => (await playerState(player)).state === 'ended', 15000)
          check('5. it ends', (await playerState(player)).state === 'ended')
          await player.getByRole('button', { name: /^Watch Sam Moreau's reaction .* again$/ }).click()
          await sleep(500)
          s = await playerState(player)
          check('5. Watch again starts both from the beginning, in step', s.state === 'playing' && s.segment === 0 && near(s.orig.t, s.startMs / 1000) && s.orig.paused)
          await player.getByRole('button', { name: 'Pause reaction' }).click()
        }
        await ctx.close()
      }
    }

    // 6. Nothing earns from a reaction, shown or played.
    const sessionsAfter = sql(`select count(*) from sim.video_sessions where member_id in ('${V.id}', '${S.id}') and post_id in ('${originalId}', '${takeId}')`)
    check('6. no viewing session was opened for Vic or Sam (shown in Home, or played)', sessionsBefore === '0' && sessionsAfter === '0', `${sessionsBefore} then ${sessionsAfter}`)
    check('6. no "played" view of the original was reported', sql(`select count(*) from social.post_views where viewer_id in ('${V.id}', '${S.id}') and post_id = '${originalId}' and basis = 'played'`) === '0')
    check('6. no Connection Points for watching (no video completion for Vic or Sam)', sql(`select count(*) from sim.points_ledger where member_id in ('${V.id}', '${S.id}') and action = 'video_completion'`) === '0')

    // 7. SP-PRODUCT-007F (Porcelain Create; design_v2, composer_v2 and live_camera on): after the checks above, so these
    //    posts can't touch them. The founder's goal: Create, Capture, Publish. Photos are opened to members on this local
    //    database only for this step (put back as recorded at the end). At 320 x 568, 360 x 640 and 390 x 844 Sam starts
    //    on Home and taps Create: the camera is asked for once, inside that tap, and opens full screen in Photo with
    //    Photo, Video, Text and Library on screen and the header and navigation hidden (WCAG 2.2 AA). At 390 every tap is
    //    counted: Create, Take photo, Publish, exactly three, and the photo is stored as a published photo post. At 320
    //    and 360 Sam switches to Video inside the camera: the time shows against the server's limit (5:00, or 15:00 with extended video), Stop goes
    //    straight to the preview with Retake and Publish on screen (also with the caption focused; WCAG 2.2 AA); at 320
    //    Retake and Close; at 360 the recording is published through the real upload path. Then the fallbacks: a refused
    //    camera and a device with no camera land on Create's choices with the help, Choose from library and Write a text
    //    post (the picker opens only when tapped); and the rollback: with live_camera, then composer_v2, off, Create is
    //    today's composer and no camera is asked for.
    {
      const inView = async (page, loc) => {
        const b = await loc.boundingBox()
        const vp = page.viewportSize()
        return !!b && b.y >= 0 && b.x >= 0 && b.y + b.height <= vp.height + 0.5 && b.x + b.width <= vp.width + 0.5
      }
      const countCamera = () => {
        window.__cameraAsked = 0
        const md = navigator.mediaDevices
        const real = md && md.getUserMedia ? md.getUserMedia.bind(md) : null
        if (real) md.getUserMedia = (c) => { window.__cameraAsked++; return real(c) }
      }
      const chromeHidden = async (page) => !(await page.getByTestId('member-header').isVisible()) && !(await page.getByTestId('member-bar').isVisible())
      // Home, settled, with the Create tab of the phone bar ready.
      const openHome = async (page) => {
        await signIn(page, S.email)
        await page.goto(`${APP}/app`)
        await page.locator('[data-testid="member-header"][data-design="signature"]').waitFor({ timeout: 30000 })
        await page.getByTestId('member-bar').getByRole('link', { name: 'Create' }).waitFor()
        await sleep(800)
      }
      const createTab = (page) => page.getByTestId('member-bar').getByRole('link', { name: 'Create' })
      const media = sql('select photos_enabled::text, photos_audience from ops.media_settings').split('|')
      sql("select public.svc_photo_check_record('founder', 600, true, 'sp004b-create') from generate_series(1, 6)")
      sql("select ops.set_media_settings('founder', true, 2000000000, 10, 20)")
      sql("select ops.set_photo_audience('founder', 'members', 'OPEN PHOTO POSTING TO ALL MEMBERS')")
      try {
        for (const [width, height] of [[320, 568], [360, 640], [390, 844]]) {
          const label = `${width} x ${height}`
          const ctx = await newContext(browser, { camera: true, viewport: { width, height } })
          await ctx.addInitScript(countCamera)
          const page = await ctx.newPage()
          await openHome(page)
          let pickers = 0
          page.on('filechooser', () => pickers++)
          let taps = 0
          const tap = async (loc) => {
            taps++
            await loc.click()
          }
          check(`7. ${label}: nothing asks for the camera before Create is tapped`, (await page.evaluate(() => window.__cameraAsked)) === 0)
          // Tap 1: Create opens the Quick Picks sheet, and nothing else happens.
          await tap(createTab(page))
          const sheet = page.getByTestId('create-sheet')
          await sheet.waitFor({ timeout: 30000 })
          await sleep(600)
          const picks = (await sheet.locator('[data-testid^="quick-pick-"]').allInnerTexts()).map((t) => t.trim())
          check(`7. ${label}: Create opens the Create a post sheet with Library, Photo and Video on screen, and no Text`,
            picks.join(',') === 'Library,Photo,Video' && (await sheet.getByText(/text/i).count()) === 0 && (await inView(page, sheet.getByTestId('quick-pick-video'))), picks.join(', '))
          check(`7. ${label}: the sheet asks for nothing: no camera, no picker, no camera layer`,
            (await page.evaluate(() => window.__cameraAsked)) === 0 && pickers === 0 && (await page.getByTestId('live-camera').count()) === 0)
          const sheetViolations = await axe(page, '[data-testid="create-sheet"]')
          check(`7. ${label}: the Create sheet meets WCAG 2.2 AA (axe)`, sheetViolations.length === 0, sheetViolations.join(', '))
          if (width === 360) {
            // Escape closes it; nothing was asked for; Create opens it again.
            await page.keyboard.press('Escape')
            await sheet.waitFor({ state: 'detached', timeout: 10000 })
            check(`7. ${label}: Escape closes the sheet, with nothing asked for`, (await page.evaluate(() => window.__cameraAsked)) === 0)
            await createTab(page).click()
            await sheet.waitFor({ timeout: 10000 })
          }
          // Tap 2: Photo. The camera is asked for inside this tap.
          await tap(sheet.getByTestId('quick-pick-photo'))
          const layer = page.locator('[data-testid="live-camera"][data-layout="fullscreen"]')
          await layer.waitFor({ timeout: 30000 })
          await until(async () => (await layer.getAttribute('data-phase')) === 'live', 30000)
          const shutter = page.getByRole('button', { name: 'Take photo' })
          const modes = (await layer.getByRole('group', { name: 'What to make' }).getByRole('button').allInnerTexts()).map((t) => t.trim())
          check(`7. ${label}: Photo opens the full-screen camera in Photo, with Photo and Video inside it and no Text`,
            (await layer.getAttribute('data-kind')) === 'photo' && modes.join(',') === 'Photo,Video' && (await page.getByTestId('capture-mode-photo').getAttribute('aria-pressed')) === 'true', modes.join(', '))
          check(`7. ${label}: the camera was asked for once, inside the Photo tap`, (await page.evaluate(() => window.__cameraAsked)) === 1)
          check(`7. ${label}: the header and navigation are hidden; Close, Take photo and Library are on screen`,
            (await chromeHidden(page)) && (await inView(page, page.getByRole('button', { name: 'Close camera' }))) && (await inView(page, shutter)) && (await inView(page, page.getByTestId('capture-library'))))
          const camViolations = await axe(page, '[data-testid="live-camera"]')
          check(`7. ${label}: the camera layer meets WCAG 2.2 AA (axe)`, camViolations.length === 0, camViolations.join(', '))
          const review = page.getByRole('dialog', { name: 'Review' })
          if (width === 390) {
            // Tap 3: Capture, straight to the preview.
            await tap(shutter)
            await review.waitFor({ timeout: 30000 })
            check(`7. ${label}: Take photo goes straight to the preview, full screen, with Retake and Publish on screen`,
              (await chromeHidden(page)) && (await review.getByTestId('review-photo').isVisible()) && (await inView(page, review.getByTestId('review-retake'))) && (await inView(page, review.getByTestId('composer-publish'))))
            const reviewViolations = await axe(page, '[data-testid="review-layer"]')
            check(`7. ${label}: the photo preview meets WCAG 2.2 AA (axe)`, reviewViolations.length === 0, reviewViolations.join(', '))
            // Tap 4: Publish, with no caption.
            await tap(review.getByTestId('composer-publish'))
            await page.getByRole('button', { name: 'View post' }).waitFor({ timeout: 120000 })
            const stored = sql(`select count(*) from social.posts p where p.author_id = '${S.id}' and p.media_kind = 'photo' and p.created_at > now() - interval '10 minutes'`)
            check(`7. ${label}: Create, Photo, Capture, Publish: exactly four taps from Home to a published photo`, taps === 4 && stored === '1', `taps ${taps}, photo posts ${stored}`)
            check(`7. ${label}: the camera was asked for only once, and no picker opened`, (await page.evaluate(() => window.__cameraAsked)) === 1 && pickers === 0)
            check(`7. ${label}: once published the header and navigation are back`, (await page.getByTestId('member-header').isVisible()) && (await page.getByTestId('member-bar').isVisible()))
          } else {
            // Video, one tap away inside the camera.
            await page.getByTestId('capture-mode-video').click()
            await until(async () => (await layer.getAttribute('data-kind')) === 'video' && (await layer.getAttribute('data-phase')) === 'live', 30000)
            const record = page.getByRole('button', { name: 'Start recording' })
            // The original's limit follows the server: 5:00, or 15:00 once SP-PRODUCT-007 extended video (20270130800000) is in.
            const limit = sql(`select case when exists (select 1 from pg_attribute where attrelid = to_regclass('ops.media_settings') and attname = 'video_member_cap_bytes' and not attisdropped) then '15:00' else '5:00' end`)
            check(`7. ${label}: Video inside the camera: Record on screen, the server's limit shown`, (await inView(page, record)) && (await page.getByTestId('capture-timer').innerText()).trim() === `Up to ${limit}`, limit)
            await record.click()
            await sleep(2300)
            const timer = (await page.getByTestId('capture-timer').innerText()).trim()
            check(`7. ${label}: the time shows against the server's limit, with Stop on screen`, new RegExp(`^0:0[1-3] / ${limit}$`).test(timer) && (await inView(page, page.getByRole('button', { name: 'Stop recording' }))), timer)
            await page.getByRole('button', { name: 'Stop recording' }).click()
            await review.waitFor({ timeout: 30000 })
            check(`7. ${label}: Stop goes straight to the preview (no Use step), still full screen, with the recording playable`,
              (await chromeHidden(page)) && (await page.getByTestId('capture-use').count()) === 0 && (await review.getByTestId('review-video').isVisible()))
            check(`7. ${label}: Retake and Publish are on screen`, (await inView(page, review.getByTestId('review-retake'))) && (await inView(page, review.getByTestId('composer-publish'))))
            await review.getByLabel('Caption').click()
            check(`7. ${label}: with the caption focused, Publish is still on screen`, await inView(page, review.getByTestId('composer-publish')))
            const reviewViolations = await axe(page, '[data-testid="review-layer"]')
            check(`7. ${label}: the preview meets WCAG 2.2 AA (axe)`, reviewViolations.length === 0, reviewViolations.join(', '))
            if (width === 320) {
              // Retake reopens the camera in Video; Close returns to Create's choices with the header and navigation back.
              await review.getByRole('button', { name: 'Retake' }).click()
              await layer.waitFor({ timeout: 30000 })
              check(`7. ${label}: Retake reopens the camera in Video`, (await layer.getAttribute('data-kind')) === 'video')
              await page.getByRole('button', { name: 'Close camera' }).click()
              await page.getByTestId('create-modes').waitFor()
              check(`7. ${label}: Close returns to Create's choices, the header and navigation back`, (await page.getByTestId('member-header').isVisible()) && (await page.getByTestId('member-bar').isVisible()))
            } else {
              const body = `Recorded on Create ${RUN}`
              await review.getByLabel('Caption').fill(body)
              await review.getByText(/Ready to post/).waitFor({ timeout: 120000 })
              await review.getByTestId('composer-publish').click()
              await page.getByRole('button', { name: 'View post' }).waitFor({ timeout: 120000 })
              const stored = sql(`select u.status from social.posts p join social.post_media m on m.post_id = p.id join social.media_uploads u on u.id = m.upload_id where p.author_id = '${S.id}' and p.body = '${body}'`)
              check(`7. ${label}: the recording is published through the real upload path (stored as a published video post)`, stored === 'published', stored)
            }
          }
          check(`7. ${label}: the device picker never opened by itself`, pickers === 0)
          await ctx.close()
        }
        // Fallbacks: a refused camera, then a device with no camera.
        for (const [name, problem] of [['NotAllowedError', 'denied'], ['NotFoundError', 'no_camera']]) {
          const label = `7. ${problem === 'denied' ? 'refused camera' : 'no camera'} (320 x 568)`
          // A computer with no camera has the camera permission allowed (it's just that there is none); a browser context
          // never given the permission reports it as denied in headless Chromium, which the app rightly reads as a
          // refusal (the established rule for vaguely reported errors). So only the refused case leaves it ungranted.
          const ctx = await newContext(browser, { camera: problem === 'no_camera', viewport: { width: 320, height: 568 } })
          await ctx.addInitScript((errName) => {
            window.__cameraAsked = 0
            navigator.mediaDevices.getUserMedia = async () => {
              window.__cameraAsked++
              throw Object.assign(new Error('camera'), { name: errName })
            }
          }, name)
          const page = await ctx.newPage()
          await openHome(page)
          let pickers = 0
          page.on('filechooser', () => pickers++)
          await createTab(page).click()
          await page.getByTestId('create-sheet').getByTestId('quick-pick-photo').click()
          const notice = page.getByTestId('camera-notice')
          await notice.waitFor({ timeout: 30000 })
          await sleep(800)
          check(`${label}: Create falls back to its choices, explained, the header and navigation shown, no camera layer left`,
            (await notice.getAttribute('data-problem')) === problem && (await page.getByTestId('live-camera').count()) === 0 && (await page.getByTestId('create-modes').isVisible()) && (await page.getByTestId('member-bar').isVisible()) && (await page.evaluate(() => window.__cameraAsked)) === 1)
          if (problem === 'denied') check(`${label}: the device steps and Try again`, (await page.getByTestId('capture-enable-steps').isVisible()) && (await inView(page, page.getByTestId('camera-notice-retry'))))
          else check(`${label}: no Try again (it can't help)`, (await page.getByTestId('camera-notice-retry').count()) === 0)
          check(`${label}: Choose from library is on screen, and there is no text post choice`, (await inView(page, page.getByTestId('camera-notice-library'))) && (await page.getByTestId('camera-notice-write').count()) === 0 && (await page.getByText(/text post/i).count()) === 0)
          const v = await axe(page, 'main')
          check(`${label}: Create's choices with the notice meet WCAG 2.2 AA (axe)`, v.length === 0, v.join(', '))
          check(`${label}: the picker is never opened by itself`, pickers === 0)
          const chooser = page.waitForEvent('filechooser', { timeout: 10000 }).then(() => true).catch(() => false)
          await page.getByTestId('camera-notice-library').click()
          check(`${label}: Choose from library opens the device picker when tapped`, await chooser)
          await ctx.close()
        }
        // Rollback: live_camera off, then composer_v2 off. Create is today's composer, and no camera is asked for.
        for (const sw of ['live_camera', 'composer_v2']) {
          await setSwitch(tF, sw, false)
          try {
            const ctx = await newContext(browser, { camera: true, viewport: { width: 390, height: 844 } })
            await ctx.addInitScript(countCamera)
            const page = await ctx.newPage()
            await openHome(page)
            await createTab(page).click()
            const form = page.getByTestId('post-composer')
            await form.waitFor({ timeout: 30000 })
            await sleep(1200)
            const variant = await form.getAttribute('data-variant')
            check(`7. rollback, ${sw} off: Create opens today's composer, with no camera asked for and no Porcelain choices`,
              (await page.evaluate(() => window.__cameraAsked)) === 0 && (await page.getByTestId('live-camera').count()) === 0 && (await page.getByTestId('create-modes').count()) === 0 &&
                (sw === 'composer_v2' ? variant === null : variant === 'simple' && (await form.getAttribute('data-layout')) === null),
              `variant ${variant}`)
            await ctx.close()
          } finally {
            await setSwitch(tF, sw, true)
          }
        }
      } finally {
        sql(`select ops.set_photo_audience('founder', '${media[1]}'${media[1] === 'members' ? ", 'OPEN PHOTO POSTING TO ALL MEMBERS'" : ''})`)
        sql(`select ops.set_media_settings('founder', ${media[0] === 'true'}, 2000000000, 10, 20)`)
      }
    }
    check('no CSP violations', csp.length === 0, csp.slice(0, 3).join(' | '))
    check('no console errors', consoleErrors.length === 0, consoleErrors.slice(0, 3).join(' | '))
  } catch (e) {
    failures++
    console.log(`FAIL  the journey stopped: ${e && e.stack ? e.stack : e}`)
  } finally {
    // Every switch back as recorded, always.
    if (recorded && tF) {
      for (const s of SWITCHES) {
        try {
          if (switchStates()[s] !== recorded[s]) await setSwitch(tF, s, recorded[s])
        } catch (e) {
          console.log(`could not put ${s} back: ${e.message}`)
        }
      }
      const back = switchStates()
      check('every switch is back as recorded', SWITCHES.every((s) => back[s] === recorded[s]), SWITCHES.filter((s) => back[s] !== recorded[s]).join(', '))
    }
    await browser.close()
  }
  console.log(failures ? `\n${failures} check(s) failed` : '\nAll checks passed')
  process.exit(failures ? 1 : 0)
})()
