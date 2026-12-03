// SP-UX-002 publishing refinement in a real browser, against a real LOCAL
// Supabase (the database, Storage and the Edge runtime with post-media),
// with the vercel.json security headers applied. At a phone width (390) and
// a desktop width (1280):
//
//  1. Text: "Publishing your post…" with an indeterminate Cobalt line while
//     app_create_post is held; no "Your post is live!" and no post in the
//     database until the server answers; then Home with the confirmation.
//  2. Photo on a slow connection (throttled upload): the preview stays on
//     screen, the line is indeterminate (no percentage exists), no technical
//     words; then live, stored once.
//  3. Interrupted photo upload (the request aborted): "Your post couldn't be
//     published." with a reason and Try again; Try again keeps the photo and
//     caption and posts once.
//  4. Video on a slow connection: Post while it is getting ready; the line
//     follows the measured upload; the member leaves Create and a compact line
//     follows them; one upload request is aborted and the connection drops for
//     a moment (both shown and recovered); "Your post is live!" only once the
//     post exists; View post opens it; stored once.
//  5. Reduced motion: the indeterminate line stands still.
// WCAG 2.2 AA on the publishing states, no sideways scrolling, no CSP violations.
// Run by scripts/e2e/publishing-journey.sh (its own Supabase project and ports).
const { chromium } = require('playwright')
const { execFileSync } = require('node:child_process')
const { readFileSync, existsSync, mkdtempSync, statSync } = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const env = (k) => {
  const v = process.env[k]
  if (!v) throw new Error(`Missing ${k}; run through scripts/e2e/publishing-journey.sh`)
  return v
}
const APP = env('APP_URL')
const API = env('API_URL')
const DB = env('DB_URL')
const SERVICE = env('SERVICE_ROLE_KEY')
if (!/^http:\/\/(127\.0\.0\.1|localhost):/.test(API)) throw new Error('Refusing: not a local Supabase')
const SHOTS = process.env.SHOTS_DIR || ''
const vercel = JSON.parse(readFileSync(path.join(__dirname, '..', 'vercel.json'), 'utf8'))
const SECURITY_HEADERS = Object.fromEntries(
  vercel.headers.find((h) => h.source === '/(.*)').headers.map((h) => [h.key.toLowerCase(), h.value.replace(/https:\/\/[a-z0-9]+\.supabase\.co/g, API)]),
)
const AXE = readFileSync(path.join(__dirname, '..', 'node_modules', 'axe-core', 'axe.min.js'), 'utf8')
const RUN = String(Date.now()).slice(-7)
const PASSWORD = 'Publish-Journey-42-pass'
const TECHNICAL = /encod|compress|transcod|convert|storage|database|server|upload|verif|chunk|bitrate|codec|h\.?264|\d+\s?%/i
let failures = 0
const check = (name, ok, detail = '') => {
  if (!ok) failures++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`)
}
const sql = (q) => execFileSync('psql', [DB, '-v', 'ON_ERROR_STOP=1', '-qAt', '-c', q]).toString().trim()
const lit = (s) => `'${String(s).replaceAll("'", "''")}'`
const admin = { apikey: SERVICE, Authorization: `Bearer ${SERVICE}`, 'Content-Type': 'application/json' }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

/** A 30 second 720p H.264 clip at about 2.4 Mbps (sent as it is, in two upload requests). */
function videoFixture() {
  if (process.env.VIDEO_FIXTURE && existsSync(process.env.VIDEO_FIXTURE)) return process.env.VIDEO_FIXTURE
  const out = path.join(mkdtempSync(path.join(os.tmpdir(), 'pubj-')), 'walk-720p-30s.mp4')
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=1280x720:rate=30', '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=44100', '-t', '30',
    '-c:v', 'libx264', '-profile:v', 'main', '-pix_fmt', 'yuv420p', '-b:v', '2300k', '-maxrate', '2400k', '-bufsize', '4800k', '-c:a', 'aac', '-b:a', '96k', '-movflags', '+faststart', out])
  return out
}

async function member(tag, name) {
  const email = `pub-${tag}-${RUN}@example.test`
  const r = await fetch(`${API}/auth/v1/admin/users`, { method: 'POST', headers: admin, body: JSON.stringify({ email, password: PASSWORD, email_confirm: true }) })
  const { id } = await r.json()
  sql(`update public.profiles set username = 'pub${tag}${RUN}', display_name = ${lit(name)} where id = '${id}'`)
  sql(`select ops.grant_member_access('${id}', 'tester', 'publishing-journey')`)
  sql(`insert into social.profile_details (user_id, onboarded_at) values ('${id}', now()) on conflict (user_id) do nothing`)
  return { id, email, name }
}
async function axe(page, scope) {
  await page.evaluate(AXE)
  return page.evaluate(
    async (sel) =>
      (await window.axe.run(sel ? document.querySelector(sel) : document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] })).violations.map(
        (v) => `${v.id} x${v.nodes.length} [${v.nodes.map((n) => `${n.target.join(' ')}: ${n.failureSummary || ''}`).join('; ').slice(0, 300)}]`,
      ),
    scope || null,
  )
}
async function newContext(browser, opts = {}) {
  const ctx = await browser.newContext({ deviceScaleFactor: 2, ...opts })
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
  return ctx
}
async function signIn(page, email) {
  await page.goto(`${APP}/sign-in?next=%2Fapp`)
  await page.getByLabel('Email address', { exact: true }).fill(email)
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.getByRole('heading', { name: 'Home' }).waitFor()
}
const makePhoto = (page, w, h) =>
  page.evaluate(async ([w, h]) => {
    const c = document.createElement('canvas')
    c.width = w
    c.height = h
    const g = c.getContext('2d')
    const grad = g.createLinearGradient(0, 0, w, h)
    grad.addColorStop(0, '#2447a6')
    grad.addColorStop(1, '#a8d9cf')
    g.fillStyle = grad
    g.fillRect(0, 0, w, h)
    // Noise, so the prepared JPEG is a realistic size to send.
    const img = g.getImageData(0, 0, w, h)
    for (let i = 0; i < img.data.length; i += 4) img.data[i + 3] = 255, (img.data[i] = (img.data[i] + Math.random() * 12) | 0)
    g.putImageData(img, 0, 0)
    const b = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.95))
    return [...new Uint8Array(await b.arrayBuffer())]
  }, [w, h]).then((a) => Buffer.from(a))
const sideways = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
async function throttle(page, upKBps, latency = 300) {
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Network.enable')
  await cdp.send('Network.emulateNetworkConditions', { offline: false, latency, downloadThroughput: 1_500_000, uploadThroughput: upKBps * 1024 })
  return async () => {
    await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 }).catch(() => {})
    await cdp.detach().catch(() => {})
  }
}
const shot = async (page, name) => {
  if (!SHOTS) return
  await page.waitForTimeout(250)
  await page.screenshot({ path: path.join(SHOTS, `after-${page.viewportSize().width}-${name}.png`) })
}
const postsWith = (author, body) => sql(`select count(*) from social.posts where author_id = '${author}' and body = ${lit(body)} and deleted_at is null`)
const liveToast = (page) => page.getByTestId('toast-region').getByText('Your post is live!')
const postButton = (page) => page.getByRole('button', { name: 'Post', exact: true })

;(async () => {
  const VIDEO = videoFixture()
  const browser = await chromium.launch({ args: ['--disable-features=LocalNetworkAccessChecks,BlockInsecurePrivateNetworkRequests,PrivateNetworkAccessSendPreflights'] })
  // Photos and videos on, as the founder would after the gates (local database only; put back at the end).
  sql("select public.svc_photo_check_record('founder', 600, true, 'journey') from generate_series(1, 6)")
  sql("select ops.set_media_settings('founder', true, 2000000000, 10, 20)")
  sql("select ops.set_photo_audience('founder', 'members', 'OPEN PHOTO POSTING TO ALL MEMBERS')")
  const before = sql("select enabled from ops.feature_switches where feature = 'video_posts'")
  sql(`update ops.media_settings set video_storage_cap_bytes = 50::bigint * 1024 * 1024 * 1024 where id;
       update ops.feature_switches set enabled = true, updated_at = now(), updated_by = 'journey' where feature in ('video_posts', 'video_playback');
       insert into ops.feature_switch_events (feature, enabled, reason, changed_by) values ('video_posts', true, 'Publishing journey', 'journey')`)
  const csp = []
  try {
    for (const [width, height, label] of [[390, 844, 'phone'], [1280, 860, 'desktop']]) {
      const M = await member(label === 'phone' ? 'm' : 'd', label === 'phone' ? 'Mo Mobile' : 'Dee Desk')
      const ctx = await newContext(browser, { viewport: { width, height } })
      const page = await ctx.newPage()
      page.on('console', (m) => /Content Security Policy/i.test(m.text()) && csp.push(m.text()))
      await signIn(page, M.email)
      const at = `at ${width}px`

      // 1. Text: live only once the server has stored it.
      {
        const body = `Text post ${label} ${RUN}`
        let release
        const gate = new Promise((r) => (release = r))
        let seenByServer = false
        await page.route('**/rest/v1/rpc/app_create_post*', async (route) => {
          await gate
          seenByServer = true
          await route.continue()
        })
        await page.goto(`${APP}/app/new`)
        await page.getByRole('textbox', { name: 'Write a post' }).fill(body)
        await postButton(page).click()
        const status = page.getByTestId('publishing-status')
        await status.waitFor()
        await page.waitForTimeout(600)
        check(`${at}, text: "Publishing your post…" with an indeterminate Cobalt line`,
          (await status.getByRole('status').textContent()) === 'Publishing your post…'
          && (await status.getByRole('progressbar').getAttribute('data-indeterminate')) === 'true'
          && (await status.getByRole('progressbar').getAttribute('aria-valuenow')) === null)
        check(`${at}, text: no confirmation and no stored post while the server hasn't answered`, (await liveToast(page).count()) === 0 && postsWith(M.id, body) === '0' && !seenByServer)
        const v = await axe(page, 'form')
        check(`${at}, the publishing composer has no WCAG 2.2 AA violations`, v.length === 0, v.join(', '))
        release()
        await liveToast(page).waitFor({ timeout: 15_000 })
        check(`${at}, text: "Your post is live!" once stored (one post), on Home with View post`,
          postsWith(M.id, body) === '1' && page.url() === `${APP}/app` && (await page.getByRole('button', { name: 'View post' }).count()) >= 1)
        await shot(page, '4-live')
        await page.unroute('**/rest/v1/rpc/app_create_post*')
      }

      // 2. Photo on a slow connection: the preview stays, the line is indeterminate, plain words.
      {
        const body = `Photo slow ${label} ${RUN}`
        await page.goto(`${APP}/app/new`)
        await page.getByRole('button', { name: /^Add (photo|photo or video)$/ }).waitFor()
        const jpeg = await makePhoto(page, 3024, 4032)
        await page.getByTestId('media-input').setInputFiles({ name: 'IMG_0420.jpg', mimeType: 'image/jpeg', buffer: jpeg })
        await page.getByRole('img', { name: "The photo you're adding" }).waitFor()
        await page.getByRole('textbox', { name: 'Write a post' }).fill(body)
        const unthrottle = await throttle(page, 40, 400)
        const t0 = Date.now()
        await postButton(page).click()
        const status = page.getByTestId('publishing-status')
        await status.waitFor()
        await page.waitForTimeout(700)
        const text = await page.locator('form').textContent()
        check(`${at}, photo (slow connection): the preview stays on screen with "Publishing your post…"`,
          await page.getByRole('img', { name: "The photo you're adding" }).isVisible() && (await status.getByRole('status').textContent()) === 'Publishing your post…')
        check(`${at}, photo: an indeterminate line (no measured progress exists) and no technical words or percentages`,
          (await status.getByRole('progressbar').getAttribute('data-indeterminate')) === 'true' && !TECHNICAL.test(text.replace(/\d+\/\d+/, '')), text.slice(0, 160))
        await shot(page, '1-photo-publishing')
        await liveToast(page).waitFor({ timeout: 120_000 })
        await unthrottle()
        check(`${at}, photo: live after the slow send (${Math.round((Date.now() - t0) / 1000)} s), stored once`, postsWith(M.id, body) === '1')
      }

      // 3. An interrupted photo upload: a clear failure, Try again keeps everything, one post.
      {
        const body = `Photo retry ${label} ${RUN}`
        let aborted = 0
        await page.route('**/functions/v1/post-media/photo', (route) => (aborted++ === 0 ? route.abort('connectionreset') : route.continue()))
        await page.goto(`${APP}/app/new`)
        await page.getByRole('button', { name: /^Add (photo|photo or video)$/ }).waitFor()
        await page.getByTestId('media-input').setInputFiles({ name: 'IMG_0421.jpg', mimeType: 'image/jpeg', buffer: await makePhoto(page, 2000, 1500) })
        await page.getByRole('img', { name: "The photo you're adding" }).waitFor()
        await page.getByRole('textbox', { name: 'Write a post' }).fill(body)
        await postButton(page).click()
        const failed = page.locator('[data-testid="publishing-status"][data-phase="failed"]')
        await failed.waitFor({ timeout: 20_000 })
        const reason = await failed.getByRole('alert').textContent()
        check(`${at}, interrupted photo: "Your post couldn't be published." with a reason the member can act on`,
          (await failed.textContent()).includes("Your post couldn't be published.") && reason.length > 20, reason)
        check(`${at}, interrupted photo: the photo and caption are kept, with Try again`,
          await page.getByRole('img', { name: "The photo you're adding" }).isVisible()
          && (await page.getByRole('textbox', { name: 'Write a post' }).inputValue()) === body
          && (await failed.getByRole('button', { name: 'Try again' }).count()) === 1)
        check(`${at}, interrupted photo: nothing stored and no confirmation`, postsWith(M.id, body) === '0' && (await liveToast(page).count()) === 0)
        const v = await axe(page, 'form')
        check(`${at}, the failure state has no WCAG 2.2 AA violations`, v.length === 0, v.join(', '))
        await shot(page, '5-failed')
        await failed.getByRole('button', { name: 'Try again' }).click()
        await liveToast(page).waitFor({ timeout: 30_000 })
        check(`${at}, Try again publishes the same post once`, postsWith(M.id, body) === '1')
        await page.unroute('**/functions/v1/post-media/photo')
      }

      // 4. Video: Post while it gets ready, leave Create, an aborted request and a dropped connection, then live.
      {
        const body = `Video walk ${label} ${RUN}`
        let patches = 0
        await page.route('**/storage/v1/upload/resumable/**', (route) => {
          // The first chunk's request is cut off mid-way: the upload asks where it got to and carries on.
          if (route.request().method() === 'PATCH' && patches++ === 0) return route.abort('connectionreset')
          return route.continue()
        })
        await page.goto(`${APP}/app/new`)
        await page.getByRole('button', { name: /^Add (video|photo or video)$/ }).waitFor()
        const unthrottle = await throttle(page, 700, 250)
        await page.getByTestId('media-input').setInputFiles(VIDEO)
        const draft = page.getByTestId('video-attachment')
        await draft.getByText('Getting your video ready…').waitFor({ timeout: 30_000 })
        check(`${at}, video: "Getting your video ready…" with no technical words`, !TECHNICAL.test((await draft.textContent()).replace(/walk-720p-30s\.mp4/, '')), (await draft.textContent()).slice(0, 160))
        await page.getByRole('textbox', { name: 'Write a post' }).fill(body)
        check(`${at}, video: Post can be pressed while it is getting ready`, await postButton(page).isEnabled())
        await postButton(page).click()
        const status = page.getByTestId('publishing-status')
        await status.waitFor()
        // A measured value appears only once a request has finished (about two thirds, after the first 6 MB).
        let measured = null
        for (let i = 0; i < 300 && !measured; i++) {
          const v = await status.getByRole('progressbar').getAttribute('aria-valuenow').catch(() => null)
          if (v && Number(v) > 0 && Number(v) < 100) measured = Number(v)
          else await page.waitForTimeout(200)
        }
        const firstChunk = Math.round(((6 * 1024 * 1024) / statSync(VIDEO).size) * 100)
        check(`${at}, video: the line follows the measured upload (${measured}%, the first 6 MB of the file), never an invented figure`, measured === firstChunk)
        check(`${at}, video: the first request was cut off and the upload carried on`, patches >= 2)
        await shot(page, '2-video-publishing')
        // Leave Create: the publish carries on; a compact line follows.
        await page.getByRole('link', { name: 'Discover' }).first().click()
        await page.waitForURL(/\/app\/discover/)
        const row = page.getByTestId('publishing-row')
        await row.waitFor()
        check(`${at}, navigation: a compact publishing line follows the member to Discover`,
          ['preparing', 'sending', 'processing', 'posting'].includes(await row.getAttribute('data-phase')) && (await row.textContent()).includes("Keep Splitpost open until it's live."))
        check(`${at}, navigation: the line sits under the header without covering the page`, ((await row.boundingBox())?.height ?? 999) < 120 && (await sideways(page)) <= 0)
        await page.waitForTimeout(400) // after the line's short fade-in
        const v = await axe(page, '[data-testid="publishing-indicator"]')
        check(`${at}, the publishing line has no WCAG 2.2 AA violations`, v.length === 0, v.join(', '))
        await shot(page, '3-indicator')
        // The connection drops for a moment: said at once, and it carries on afterwards.
        if ((await row.getAttribute('data-phase')) === 'sending') {
          await ctx.setOffline(true)
          await row.getByText(/You're offline\./).waitFor({ timeout: 5000 }).catch(() => {})
          check(`${at}, interrupted: going offline is shown on the line at once`, /You're offline\./.test(await row.textContent()))
          await shot(page, '6-offline')
          await sleep(2500)
          await ctx.setOffline(false)
        }
        check(`${at}, no confirmation before the server has the post`, (await row.getAttribute('data-phase')) === 'live' || postsWith(M.id, body) === '0')
        await page.locator('[data-testid="publishing-row"][data-phase="live"]').waitFor({ timeout: 180_000 })
        await unthrottle()
        check(`${at}, video: "Your post is live!" on the line once stored, once`, (await row.getByRole('status').textContent()) === 'Your post is live!' && postsWith(M.id, body) === '1')
        await shot(page, '7-indicator-live')
        await row.getByRole('button', { name: 'View post' }).click()
        await page.waitForURL(/\/app\/post\//)
        await page.getByTestId('post').filter({ hasText: body }).first().waitFor()
        check(`${at}, View post opens the new video post`, (await page.getByTestId('post-video').count()) >= 1)
        await page.unroute('**/storage/v1/upload/resumable/**')
      }
      await ctx.close()
    }

    // 5. Reduced motion: the indeterminate line stands still.
    {
      const M = await member('r', 'Rae Reduced')
      for (const motion of ['reduce', 'no-preference']) {
        const ctx = await newContext(browser, { viewport: { width: 390, height: 844 }, reducedMotion: motion })
        const page = await ctx.newPage()
        await signIn(page, M.email)
        let release
        const gate = new Promise((r) => (release = r))
        await page.route('**/rest/v1/rpc/app_create_post*', async (route) => (await gate, route.continue()))
        await page.goto(`${APP}/app/new`)
        await page.getByRole('textbox', { name: 'Write a post' }).fill(`Motion ${motion} ${RUN}`)
        await postButton(page).click()
        const bar = page.getByTestId('publishing-status').getByRole('progressbar')
        await bar.waitFor()
        const anim = await bar.locator('div').first().evaluate((el) => getComputedStyle(el).animationName)
        check(motion === 'reduce' ? 'reduced motion: the indeterminate line does not move' : 'with motion: the indeterminate line travels softly', motion === 'reduce' ? anim === 'none' : anim !== 'none', anim)
        release()
        await liveToast(page).waitFor({ timeout: 15_000 })
        await ctx.close()
      }
    }
    check('no Content Security Policy violation while publishing', csp.length === 0, csp.join(' | ').slice(0, 200))
  } finally {
    sql(`update ops.feature_switches set enabled = ${before === 't'}, updated_at = now(), updated_by = 'journey' where feature = 'video_posts';
         insert into ops.feature_switch_events (feature, enabled, reason, changed_by) values ('video_posts', ${before === 't'}, 'Publishing journey done', 'journey')`)
    await browser.close()
  }
  console.log(failures ? `\n${failures} check(s) failed` : '\nAll publishing checks passed')
  process.exit(failures ? 1 : 0)
})().catch((e) => {
  console.error(e)
  process.exit(1)
})
