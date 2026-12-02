// TEST ONLY: photographs the Connection progression (SP-GAM-002/003) in the
// real members area, mounted by the screenshot harness (e2e/harness/connection)
// with sample values. Run through scripts/e2e/connection-screenshots.sh.
// Writes PNGs at 1440, 390 and 320 px wide into SCREENSHOT_DIR (default
// e2e-dist/connection-screens, never committed), runs axe (WCAG 2.2 AA) on
// every screen at 390 and 320 px, checks there is no sideways scrolling, and
// checks that with the new functions absent nothing new shows.
// VIDEO_FILE (optional): a local WebM served as the harness video, so video
// completion can be photographed; without it that shot is skipped.
'use strict'
const { chromium } = require('playwright')
const path = require('node:path')
const { mkdirSync, readFileSync, existsSync } = require('node:fs')

const BASE = process.env.HARNESS_URL
if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(BASE || '')) throw new Error('Set HARNESS_URL to the local harness, for example http://127.0.0.1:4181')
const OUT = process.env.SCREENSHOT_DIR || path.join(__dirname, '..', 'e2e-dist', 'connection-screens')
mkdirSync(OUT, { recursive: true })
const VIDEO = process.env.VIDEO_FILE && existsSync(process.env.VIDEO_FILE) ? readFileSync(process.env.VIDEO_FILE) : null
const AXE = readFileSync(path.join(__dirname, '..', 'node_modules', 'axe-core', 'axe.min.js'), 'utf8')

/** Serves the video with byte ranges, so the player can seek in it. */
function serveVideo(route) {
  const m = /bytes=(\d+)-(\d*)/.exec(route.request().headers().range || '')
  if (!m) return route.fulfill({ status: 200, contentType: 'video/webm', headers: { 'accept-ranges': 'bytes' }, body: VIDEO })
  const start = Number(m[1])
  const end = m[2] ? Number(m[2]) : VIDEO.length - 1
  return route.fulfill({
    status: 206,
    contentType: 'video/webm',
    headers: { 'accept-ranges': 'bytes', 'content-range': `bytes ${start}-${end}/${VIDEO.length}` },
    body: VIDEO.subarray(start, end + 1),
  })
}
const first = (page) => page.locator('[data-testid="post"]').first()
async function topOf(page, locator) {
  await locator.evaluate((el) => window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 70))
}
const SHOTS = [
  { name: 'home-card', url: '/app', ready: '[data-testid="connection-card"]', shot: 'viewport' },
  {
    // SP-UX-001 moved the limit line from Home into the score sheet: open the
    // chip's sheet, then check the line is there and says the limit is reached.
    name: 'home-card-limit-reached',
    url: '/app?limit=1',
    ready: '[data-testid="score-chip"]',
    shot: 'viewport',
    act: async (page) => {
      await page.locator('[data-testid="score-chip"]').click()
      const sheet = page.getByRole('dialog', { name: 'Connection Score' })
      const limit = sheet.locator('[data-testid="connection-limit"]')
      await limit.waitFor({ timeout: 15000 })
      const text = (await limit.textContent()) || ''
      if (!/reached today's points limit/.test(text)) throw new Error(`home-card-limit-reached: the score sheet's limit line reads "${text}"`)
    },
  },
  {
    name: 'feedback-save-clique',
    url: '/app',
    ready: '[data-testid="connection-card"]',
    shot: 'viewport',
    act: async (page) => {
      await topOf(page, first(page))
      await first(page).getByRole('button', { name: 'Save' }).click()
      await page.waitForSelector('[data-testid="recognition"]')
    },
  },
  {
    name: 'feedback-limit-reached',
    url: '/app?limit=1',
    ready: '[data-testid="connection-card"]',
    shot: 'viewport',
    act: async (page) => {
      await topOf(page, first(page))
      await first(page).getByRole('button', { name: 'Save' }).click()
      await page.waitForSelector('[data-testid="recognition"]')
    },
  },
  {
    name: 'feedback-video-completion',
    url: '/app',
    ready: '[data-testid="post-video-player"]',
    shot: 'viewport',
    needsVideo: true,
    act: async (page) => {
      const video = page.locator('[data-testid="post"]', { has: page.locator('[data-testid="post-video-player"]') })
      await topOf(page, video)
      await page.locator('[data-testid="post-video-player"]').evaluate(async (v) => {
        v.muted = true
        await new Promise((r) => (v.readyState >= 1 ? r() : v.addEventListener('loadedmetadata', r, { once: true }), v.load()))
        v.currentTime = 38
        await v.play()
      })
      await page.waitForSelector('[data-testid="recognition"]', { timeout: 15000 })
    },
  },
  { name: 'my-split-unified-locked', url: '/app/split', ready: '[data-testid="split-unified"]', shot: 'full' },
  { name: 'my-split-unified-unlocked', url: '/app/split?qualified=1', ready: '[data-testid="split-unified"]', shot: 'full' },
  {
    // SP-UX-001 moved the member Production points into "Your simulated
    // earnings in detail", collapsed by default: open it, then wait for them.
    name: 'my-split-production',
    url: '/app/split?unified=0',
    ready: '[data-testid="split-more-earnings"]',
    shot: 'full',
    act: async (page) => {
      await page.locator('[data-testid="split-more-earnings"] > summary').click()
      await page.waitForSelector('[data-testid="split-points"]', { state: 'visible', timeout: 15000 })
    },
  },
  { name: 'profile-level', url: '/app/u/daniel_trains', ready: '[data-testid="profile-level-badge"]', shot: 'main' },
]
const WIDTHS = [
  { label: 'desktop', width: 1440, height: 1000 },
  { label: 'mobile', width: 390, height: 844 },
  { label: 'small', width: 320, height: 720 },
]

;(async () => {
  const browser = await chromium.launch()
  let failures = 0
  const fail = (msg) => {
    failures++
    console.log(`FAIL  ${msg}`)
  }
  for (const w of WIDTHS) {
    const context = await browser.newContext({ viewport: { width: w.width, height: w.height }, deviceScaleFactor: 2, reducedMotion: 'reduce' })
    if (VIDEO) await context.route('**/harness-video.webm', serveVideo)
    for (const s of SHOTS) {
      if (s.needsVideo && !VIDEO) {
        console.log(`SKIP  ${s.name}: no VIDEO_FILE`)
        continue
      }
      const page = await context.newPage()
      const errors = []
      page.on('pageerror', (e) => errors.push(String(e)))
      await page.goto(BASE + s.url)
      await page.waitForSelector(s.ready, { timeout: 15000 })
      await page.waitForTimeout(500)
      if (s.act) {
        try {
          await s.act(page)
        } catch (e) {
          fail(`${s.name} at ${w.width}px: ${e.message}`)
          await page.close()
          continue
        }
        await page.waitForTimeout(300)
      }
      const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
      if (errors.length > 0) fail(`${s.name} at ${w.width}px: ${errors.join('; ')}`)
      if (wide > 0) fail(`${s.name} at ${w.width}px scrolls sideways by ${wide}px`)
      if (w.width <= 390) {
        await page.evaluate(AXE)
        // Profile post tiles have a known label-content mismatch from before SP-GAM-002 (also with every new function absent); not part of this change.
        const v = await page.evaluate(async () =>
          (await window.axe.run({ exclude: [['[data-testid="post-tile"]']] }, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] })).violations.map(
            (x) => `${x.id} x${x.nodes.length} [${x.nodes.map((n) => n.target.join(' ')).join('; ').slice(0, 160)}]`,
          ),
        )
        if (v.length > 0) fail(`${s.name} at ${w.width}px axe: ${v.join(' | ')}`)
        else console.log(`PASS  ${s.name} at ${w.width}px: axe WCAG 2.2 AA, no sideways scroll`)
      }
      const file = path.join(OUT, `${s.name}-${w.label}.png`)
      if (s.shot === 'full') await page.screenshot({ path: file, fullPage: true })
      else if (s.shot === 'viewport') await page.screenshot({ path: file })
      else await page.locator('main').first().screenshot({ path: file })
      await page.close()
    }
    await context.close()
  }
  // Graceful degradation: with every new function absent, nothing new shows.
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } })
  const page = await context.newPage()
  for (const [url, ready] of [
    ['/app?gam=off', '[data-testid="post"]'],
    ['/app/split?gam=off', '[data-testid="split-more"]'], // the referrals section is inside a collapsed "More" since SP-UX-001
    ['/app/u/daniel_trains?gam=off', '[data-testid="profile-header"]'],
  ]) {
    await page.goto(BASE + url)
    await page.waitForSelector(ready, { timeout: 15000 })
    await page.waitForTimeout(500)
    const found = await page.evaluate(() =>
      ['connection-card', 'potential-points', 'split-connection-score', 'split-connection-journey', 'split-ways-to-earn', 'referral-journey', 'split-unified', 'profile-level-badge', 'profile-connection'].filter((id) =>
        document.querySelector(`[data-testid="${id}"]`),
      ),
    )
    if (found.length > 0) fail(`${url} shows ${found.join(', ')} with the functions absent`)
    else console.log(`PASS  ${url}: nothing new with the functions absent`)
  }
  await browser.close()
  if (failures > 0) {
    console.log(`${failures} failure(s)`)
    process.exit(1)
  }
  console.log(`All screens photographed into ${OUT}`)
})()
