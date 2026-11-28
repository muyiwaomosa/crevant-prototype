// TEST ONLY: photographs the Discover tabs and a repost on Home from the
// harness (fictional sample data), at 1440 and 390 px, device scale 2.
//   npx vite --config e2e/harness/discover.vite.config.ts   (in one shell)
//   node e2e/harness/discover/shoot.cjs [outDir]            (in another)
const { chromium } = require('playwright')
const path = require('node:path')
const { mkdirSync } = require('node:fs')

const BASE = process.env.HARNESS_URL || 'http://localhost:5199'
const OUT = process.argv[2] || path.join(__dirname, '..', '..', '..', 'docs', 'design', 'ux-004', 'discover')
mkdirSync(OUT, { recursive: true })

const SHOTS = [
  { name: 'for-you', path: '/app/discover', ready: (p) => p.getByTestId('post').first().waitFor() },
  { name: 'people', path: '/app/discover?face=creators', ready: (p) => p.getByTestId('person-row').first().waitFor() },
  { name: 'topics', path: '/app/discover?face=content&topic=money', ready: (p) => p.getByTestId('post').first().waitFor() },
  { name: 'repost', path: '/app', ready: (p) => p.getByTestId('reposted-by').first().waitFor() },
]
const SIZES = [
  { name: 'desktop', width: 1440, height: 1000 },
  { name: 'mobile', width: 390, height: 844 },
]

;(async () => {
  const browser = await chromium.launch()
  const errors = []
  for (const size of SIZES) {
    const ctx = await browser.newContext({ viewport: { width: size.width, height: size.height }, deviceScaleFactor: 2 })
    const page = await ctx.newPage()
    page.on('pageerror', (e) => errors.push(e.message))
    for (const s of SHOTS) {
      await page.goto(BASE + s.path)
      await s.ready(page)
      await page.waitForTimeout(400)
      const file = path.join(OUT, `${s.name}-${size.name}.png`)
      await page.screenshot({ path: file })
      console.log('saved', file)
    }
    await ctx.close()
  }
  await browser.close()
  if (errors.length) {
    console.error(errors.join('\n'))
    process.exit(1)
  }
})()
