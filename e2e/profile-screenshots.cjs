// TEST ONLY: photographs the founder profile directive in the real members
// area, mounted by the profile harness (e2e/harness/profile) with clearly
// labelled local sample fixtures; nothing is read from any server.
//
//   node_modules/.bin/vite --config e2e/harness/profile.vite.config.ts --host 127.0.0.1 --port 4193 &
//   HARNESS_URL=http://127.0.0.1:4193 PROFILE_SHOTS_OUT=/some/folder node e2e/profile-screenshots.cjs
//
// Writes <name>-mobile.png (390 x 844) and <name>-desktop.png (1280 x 800) at
// device scale factor 2, then profile-comparison.png: the key phone states
// side by side, labelled. Fails if a page shows an error or scrolls sideways.
'use strict'
const { chromium } = require('playwright')
const path = require('node:path')
const { mkdirSync, readFileSync, writeFileSync } = require('node:fs')

const BASE = process.env.HARNESS_URL
if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(BASE || '')) throw new Error('Set HARNESS_URL to the local harness, for example http://127.0.0.1:4193')
const OUT = process.env.PROFILE_SHOTS_OUT
if (!OUT) throw new Error('Set PROFILE_SHOTS_OUT to the folder for the photographs')
mkdirSync(OUT, { recursive: true })

const WIDTHS = [
  { label: 'mobile', width: 390, height: 844 },
  { label: 'desktop', width: 1280, height: 800 },
]
// full: the whole page; otherwise the first screen. act: what to do before the photograph.
const SHOTS = [
  { name: 'creator-profile-visitor', title: 'A creator, seen by a visitor', url: '/app/u/priya', ready: '[data-testid="profile-topics"]', full: true },
  { name: 'more-about-me-expanded', title: 'More about me, expanded', url: '/app/u/priya', ready: '[data-testid="profile-more-about"]', full: true,
    act: async (page) => { await page.getByRole('button', { name: 'More about me' }).click(); await page.getByTestId('profile-more-about-panel').waitFor() } },
  { name: 'own-profile-with-picture', title: 'Your profile (with a picture)', url: '/app/profile', ready: '[data-testid="profile-picture-camera"]' },
  { name: 'own-profile-no-picture', title: 'Your profile (no picture yet)', url: '/app/profile?pic=0', ready: '[data-testid="profile-add-picture"]' },
  { name: 'edit-profile', title: 'Edit profile', url: '/app/profile?edit=1', ready: '[data-testid="edit-visibility"]', full: true },
  { name: 'profile-picture-sheet', title: 'Profile picture (sheet / dialog)', url: '/app/profile', ready: '[data-testid="profile-picture-camera"]',
    act: async (page) => { await page.getByTestId('profile-picture-camera').click(); await page.getByRole('dialog', { name: 'Profile picture' }).waitFor() } },
  { name: 'profile-picture-uploading', title: 'Uploading your profile picture…', url: '/app/profile', ready: '[data-testid="profile-picture-camera"]',
    act: async (page) => {
      await page.getByTestId('profile-picture-camera').click()
      const dialog = page.getByRole('dialog', { name: 'Profile picture' })
      await dialog.getByTestId('avatar-file').setInputFiles({ name: 'sample.jpg', mimeType: 'image/jpeg', buffer: readFileSync(path.join(__dirname, '..', 'public', 'media', 'tour', 'people', 'sofia.jpg')) })
      await dialog.getByRole('button', { name: 'Save profile picture' }).click()
      await dialog.getByText('Uploading your profile picture…').waitFor()
    } },
  { name: 'onboarding-photo-step', title: 'First run: optional photo step', url: '/app?sp=photo', ready: '[data-testid="first-run-photo"]' },
  { name: 'sample-creator-profile', title: 'A sample creator', url: '/app/u/noor', ready: '[data-testid="profile-identity"]', full: true },
  { name: 'propagation-home', title: 'Pictures on Home: Clique strip and post cards', url: '/app', ready: '[data-testid="post"]' },
]
const GRID = ['creator-profile-visitor', 'more-about-me-expanded', 'own-profile-with-picture', 'own-profile-no-picture', 'profile-picture-sheet', 'onboarding-photo-step', 'edit-profile', 'sample-creator-profile']

;(async () => {
  const browser = await chromium.launch()
  let failures = 0
  for (const w of WIDTHS) {
    const context = await browser.newContext({ viewport: { width: w.width, height: w.height }, deviceScaleFactor: 2, reducedMotion: 'reduce' })
    for (const s of SHOTS) {
      const page = await context.newPage()
      const errors = []
      page.on('pageerror', (e) => errors.push(String(e)))
      await page.goto(BASE + s.url)
      await page.waitForSelector(s.ready, { timeout: 15000 })
      await page.waitForLoadState('networkidle')
      await page.waitForTimeout(700)
      if (s.act) await s.act(page)
      await page.waitForTimeout(400)
      const wide = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)
      if (errors.length > 0 || wide) {
        failures++
        console.log(`FAIL  ${s.name} at ${w.width}: ${wide ? 'scrolls sideways; ' : ''}${errors.join('; ').slice(0, 300)}`)
      }
      await page.screenshot({ path: path.join(OUT, `${s.name}-${w.label}.png`), fullPage: !!s.full })
      console.log(`saved ${s.name}-${w.label}.png`)
      await page.close()
    }
    await context.close()
  }
  // The labelled comparison grid of the key phone states (first screen of each).
  {
    const context = await browser.newContext({ viewport: { width: 1700, height: 1000 }, deviceScaleFactor: 1 })
    const page = await context.newPage()
    const cells = GRID.map((name) => {
      const s = SHOTS.find((x) => x.name === name)
      const data = readFileSync(path.join(OUT, `${name}-mobile.png`)).toString('base64')
      return `<figure><figcaption>${s.title}</figcaption><div class="frame"><img src="data:image/png;base64,${data}"></div></figure>`
    }).join('')
    await page.setContent(`<!doctype html><html><head><style>
      body{margin:0;padding:24px;background:#f3f1ea;font:600 16px system-ui,sans-serif;color:#192c49}
      h1{margin:0 0 4px;font-size:22px} p{margin:0 0 18px;font-weight:400;color:#657185}
      .grid{display:grid;grid-template-columns:repeat(4,390px);gap:20px}
      figure{margin:0} figcaption{margin:0 0 8px}
      .frame{width:390px;height:844px;overflow:hidden;border-radius:18px;box-shadow:0 1px 4px rgba(0,0,0,.15);background:#fff}
      .frame img{width:390px;display:block}
    </style></head><body><h1>Profile refinement: key phone states (390 px)</h1><p>Local harness with labelled sample fixtures (TEST ONLY); no Production data.</p><div class="grid">${cells}</div></body></html>`)
    await page.waitForTimeout(500)
    await page.screenshot({ path: path.join(OUT, 'profile-comparison.png'), fullPage: true })
    console.log('saved profile-comparison.png')
    await context.close()
  }
  await browser.close()
  console.log(failures === 0 ? 'ALL SHOTS SAVED' : `${failures} SHOT(S) FAILED`)
  process.exit(failures === 0 ? 0 : 1)
})().catch((e) => {
  console.error(e)
  process.exit(1)
})
