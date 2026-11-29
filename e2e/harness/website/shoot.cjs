// TEST ONLY: captures the five HOW screens of the public website from the
// website harness (the real members area with fictional sample data and
// SIMULATED amounts), as phone screens 390 x 844 at device scale factor 2.
//   npx vite --config e2e/harness/website.vite.config.ts   (in one shell)
//   node e2e/harness/website/shoot.cjs [outDir]            (in another)
// Writes how-<step>.png (780 x 1688); scripts/design/website-screens.py turns
// them into the WebP files in public/media/landing/screens/.
const { chromium } = require('playwright')
const path = require('node:path')
const { mkdirSync } = require('node:fs')

const BASE = process.env.HARNESS_URL || 'http://localhost:5198'
const OUT = process.argv[2] || path.join(__dirname, 'out')
mkdirSync(OUT, { recursive: true })

const SHOTS = [
  { name: 'discover', path: '/app/discover', ready: (p) => p.getByTestId('post').first().waitFor() },
  { name: 'connect', path: '/app', ready: (p) => p.getByTestId('post').first().waitFor() },
  { name: 'create', path: '/app/insights', ready: (p) => p.getByTestId('attention-face').waitFor() },
  { name: 'contribute', path: '/app/split#points', ready: (p) => p.getByTestId('split-points-section').waitFor(), scrollTo: '#points', scrollBy: 52 },
  { name: 'earn', path: '/app/split', ready: (p) => p.getByTestId('split-progression').waitFor() },
]

;(async () => {
  const browser = await chromium.launch()
  const errors = []
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, reducedMotion: 'reduce' })
  const page = await ctx.newPage()
  page.on('pageerror', (e) => errors.push(e.message))
  for (const s of SHOTS.filter((x) => !process.env.ONLY || x.name === process.env.ONLY)) {
    await page.goto(BASE + s.path)
    await s.ready(page)
    await page.evaluate(() => document.fonts.ready)
    await page.waitForTimeout(900)
    if (s.scrollTo) await page.evaluate((sel) => { document.querySelector(sel)?.scrollIntoView({ block: 'start' }); window.scrollBy(0, -64) }, s.scrollTo)
    if (s.scrollBy) await page.evaluate((y) => window.scrollBy(0, y), s.scrollBy)
    await page.waitForTimeout(400)
    const file = path.join(OUT, `how-${s.name}.png`)
    await page.screenshot({ path: file })
    console.log('saved', file)
  }
  await browser.close()
  if (errors.length) {
    console.error(errors.join('\n'))
    process.exit(1)
  }
})()
