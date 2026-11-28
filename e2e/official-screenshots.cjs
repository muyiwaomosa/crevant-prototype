// TEST ONLY: photographs the official account (20261225000000) in the real
// members area, mounted by the screenshot harness (e2e/harness/official) with
// sample people and numbers. Run through scripts/e2e/official-screenshots.sh.
// Writes docs/design/ux-004/official/*.png at 1440 and 390 px wide (device
// scale factor 2), and fails if a page shows an error or lacks what it shows.
'use strict'
const { chromium } = require('playwright')
const path = require('node:path')
const { mkdirSync } = require('node:fs')

const BASE = process.env.HARNESS_URL
if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(BASE || '')) throw new Error('Set HARNESS_URL to the local harness, for example http://127.0.0.1:4179')
const OUT = path.join(__dirname, '..', 'docs', 'design', 'ux-004', 'official')
mkdirSync(OUT, { recursive: true })

const SHOTS = [
  { name: 'home-welcome', url: '/app', ready: '[data-testid="official-welcome"]', target: 'main' },
  { name: 'profile-badge', url: '/app/u/splitpost', ready: '[data-testid="official-badge"]', target: 'main' },
  { name: 'control-panel', url: '/app/control#official', ready: '[data-testid="official-panel"]', target: '[data-testid="official-panel"]' },
]
const WIDTHS = [
  { label: 'desktop', width: 1440, height: 1000 },
  { label: 'mobile', width: 390, height: 844 },
]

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
      await page.waitForTimeout(600)
      const wide = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)
      if (errors.length > 0 || wide) {
        failures++
        console.log(`FAIL  ${s.name} at ${w.width}: ${wide ? 'scrolls sideways; ' : ''}${errors.join('; ').slice(0, 300)}`)
      }
      const file = path.join(OUT, `${s.name}-${w.label}.png`)
      if (s.target === 'main') await page.screenshot({ path: file, fullPage: false })
      else {
        // A full-page capture clipped to the panel, so the sticky header and tab bar don't cover it.
        const box = await page.locator(s.target).boundingBox()
        const y = await page.evaluate(() => window.scrollY)
        await page.screenshot({ path: file, fullPage: true, clip: { x: box.x, y: box.y + y, width: box.width, height: box.height } })
      }
      console.log(`PASS  ${s.name} at ${w.width} px: ${path.relative(path.join(__dirname, '..'), file)}`)
      await page.close()
    }
    await context.close()
  }
  await browser.close()
  process.exit(failures > 0 ? 1 : 0)
})().catch((e) => {
  console.error(e)
  process.exit(1)
})
