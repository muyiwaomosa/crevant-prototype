// Before and after previews of publishing (SP-UX-002 publishing refinement),
// taken the same way from either build against a LOCAL Supabase: run it once
// with the build before the change (MODE=before) and once with this branch
// (MODE=after). Each state is held still by pausing one request, so the two
// sets show the same moment. 390 and 1280 px, deviceScaleFactor 2.
// Env: APP_URL, API_URL, DB_URL, SERVICE_ROLE_KEY, MODE, OUT, VIDEO_FIXTURE.
const { chromium } = require('playwright')
const { execFileSync } = require('node:child_process')
const path = require('node:path')

const env = (k) => {
  const v = process.env[k]
  if (!v) throw new Error(`Missing ${k}`)
  return v
}
const APP = env('APP_URL')
const API = env('API_URL')
const DB = env('DB_URL')
const SERVICE = env('SERVICE_ROLE_KEY')
const MODE = env('MODE')
const OUT = env('OUT')
const VIDEO = env('VIDEO_FIXTURE')
if (!/^http:\/\/(127\.0\.0\.1|localhost):/.test(API)) throw new Error('Refusing: not a local Supabase')
const RUN = String(Date.now()).slice(-7)
const PASSWORD = 'Publish-Shots-42-pass'
const sql = (q) => execFileSync('psql', [DB, '-v', 'ON_ERROR_STOP=1', '-qAt', '-c', q]).toString().trim()
const admin = { apikey: SERVICE, Authorization: `Bearer ${SERVICE}`, 'Content-Type': 'application/json' }
const gate = () => {
  let release
  const p = new Promise((r) => (release = r))
  return { p, release }
}

async function member(tag, name) {
  const email = `shot-${tag}-${RUN}@example.test`
  const r = await fetch(`${API}/auth/v1/admin/users`, { method: 'POST', headers: admin, body: JSON.stringify({ email, password: PASSWORD, email_confirm: true }) })
  const { id } = await r.json()
  sql(`update public.profiles set username = 'shot${tag}${RUN}', display_name = '${name}' where id = '${id}'`)
  sql(`select ops.grant_member_access('${id}', 'tester', 'publishing-shots')`)
  sql(`insert into social.profile_details (user_id, onboarded_at) values ('${id}', now()) on conflict (user_id) do nothing`)
  return { id, email }
}
const makePhoto = (page) =>
  page.evaluate(async () => {
    const c = document.createElement('canvas')
    c.width = 2400
    c.height = 1800
    const g = c.getContext('2d')
    const grad = g.createLinearGradient(0, 0, 2400, 1800)
    grad.addColorStop(0, '#2447a6')
    grad.addColorStop(1, '#a8d9cf')
    g.fillStyle = grad
    g.fillRect(0, 0, 2400, 1800)
    g.fillStyle = 'rgba(255,255,255,0.85)'
    g.beginPath()
    g.arc(1700, 600, 260, 0, Math.PI * 2)
    g.fill()
    const b = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.92))
    return [...new Uint8Array(await b.arrayBuffer())]
  }).then((a) => Buffer.from(a))

;(async () => {
  const browser = await chromium.launch({ args: ['--disable-features=LocalNetworkAccessChecks,BlockInsecurePrivateNetworkRequests,PrivateNetworkAccessSendPreflights'] })
  sql("select public.svc_photo_check_record('founder', 600, true, 'shots') from generate_series(1, 6)")
  sql("select ops.set_media_settings('founder', true, 2000000000, 10, 20)")
  sql("select ops.set_photo_audience('founder', 'members', 'OPEN PHOTO POSTING TO ALL MEMBERS')")
  sql(`update ops.media_settings set video_storage_cap_bytes = 50::bigint * 1024 * 1024 * 1024 where id;
       update ops.feature_switches set enabled = true, updated_at = now(), updated_by = 'shots' where feature in ('video_posts', 'video_playback')`)
  try {
    for (const [width, height] of [[390, 844], [1280, 860]]) {
      const M = await member(`${MODE[0]}${width}`, 'Ada Lane')
      const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2 })
      const page = await ctx.newPage()
      const shot = (name) => page.waitForTimeout(350).then(() => page.screenshot({ path: path.join(OUT, `${MODE}-${width}-${name}.png`) }))
      await page.goto(`${APP}/sign-in?next=%2Fapp`)
      await page.getByLabel('Email address', { exact: true }).fill(M.email)
      await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
      await page.getByRole('button', { name: 'Sign in' }).click()
      await page.getByRole('heading', { name: 'Home' }).waitFor()
      const caption = page.getByRole('textbox', { name: 'Write a post' })

      // 1. A photo on its way (the photo request held).
      {
        const g = gate()
        await page.route('**/functions/v1/post-media/photo', async (r) => (await g.p, r.continue().catch(() => {})))
        await page.goto(`${APP}/app/new`)
        await page.getByRole('button', { name: /^Add (photo|photo or video)$/ }).waitFor()
        await page.getByTestId('media-input').setInputFiles({ name: 'IMG_0420.jpg', mimeType: 'image/jpeg', buffer: await makePhoto(page) })
        await page.getByRole('img', { name: "The photo you're adding" }).waitFor()
        await caption.fill('Morning light at the canal')
        await page.locator('form button[type="submit"]').click()
        await shot('1-photo-publishing')
        g.release()
        await page.getByTestId('toast-region').getByText(/Your post is live/).waitFor({ timeout: 30_000 })
        await shot('4-live')
        await page.unroute('**/functions/v1/post-media/photo')
      }

      // 2 and 3. A video part way through (its second request held), then leaving Create.
      {
        const g = gate()
        let patches = 0
        await page.route('**/storage/v1/upload/resumable/**', async (r) => {
          if (r.request().method() === 'PATCH' && ++patches === 2) await g.p
          return r.continue().catch(() => {})
        })
        await page.goto(`${APP}/app/new`)
        await page.getByRole('button', { name: /^Add (video|photo or video)$/ }).waitFor()
        await page.getByTestId('media-input').setInputFiles(VIDEO)
        await caption.fill('A walk by the water')
        for (let i = 0; i < 300 && patches < 2; i++) await page.waitForTimeout(100)
        await page.waitForTimeout(800)
        // After the change, Post can be pressed while the video is on its way.
        if (MODE === 'after') await page.locator('form button[type="submit"]').click()
        await shot('2-video-publishing')
        await page.getByRole('link', { name: 'Discover' }).first().click()
        await page.waitForURL(/\/app\/discover/)
        await page.getByRole('heading', { name: 'Discover' }).first().waitFor()
        await shot('3-after-leaving')
        g.release()
        if (MODE === 'after') {
          await page.locator('[data-testid="publishing-row"][data-phase="live"]').waitFor({ timeout: 120_000 })
          await shot('7-live-elsewhere')
        }
        await page.unroute('**/storage/v1/upload/resumable/**')
      }

      // 5. A photo request cut off: the failure.
      {
        await page.route('**/functions/v1/post-media/photo', (r) => r.abort('connectionreset'))
        await page.goto(`${APP}/app/new`)
        await page.getByRole('button', { name: /^Add (photo|photo or video)$/ }).waitFor()
        await page.getByTestId('media-input').setInputFiles({ name: 'IMG_0421.jpg', mimeType: 'image/jpeg', buffer: await makePhoto(page) })
        await page.getByRole('img', { name: "The photo you're adding" }).waitFor()
        await caption.fill('Evening by the canal')
        await page.locator('form button[type="submit"]').click()
        await page.getByRole('alert').first().waitFor({ timeout: 20_000 })
        await page.getByRole('alert').first().scrollIntoViewIfNeeded()
        await shot('5-failed')
        await page.unroute('**/functions/v1/post-media/photo')
      }
      await ctx.close()
    }
  } finally {
    sql("update ops.feature_switches set enabled = false, updated_at = now(), updated_by = 'shots' where feature = 'video_posts'")
    await browser.close()
  }
  console.log(`Saved ${MODE} previews to ${OUT}`)
})().catch((e) => {
  console.error(e)
  process.exit(1)
})
