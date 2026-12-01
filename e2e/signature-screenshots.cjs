// TEST ONLY: photographs the Cobalt Signature foundation (SP-UX-001 work
// package A) in the real members area and sign-in page, mounted by the
// screenshot harness (e2e/harness/signature) with sample data, and runs axe
// (WCAG 2.2 AA) on each screen. Usage:
//
//   node_modules/.bin/vite build --config e2e/harness/signature.vite.config.ts
//   node_modules/.bin/vite preview --config e2e/harness/signature.vite.config.ts --host 127.0.0.1 --port 4181
//   HARNESS_URL=http://127.0.0.1:4181 OUT=/some/dir node e2e/signature-screenshots.cjs [prefix]
//
// Writes <prefix>-<screen>-<width>.png into OUT; prints axe violations and
// fails if a page errors, scrolls sideways or has a violation.
'use strict'
const { chromium } = require('playwright')
const path = require('node:path')
const { mkdirSync, readFileSync } = require('node:fs')

const BASE = process.env.HARNESS_URL
if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(BASE || '')) throw new Error('Set HARNESS_URL to the local harness, for example http://127.0.0.1:4181')
const OUT = process.env.OUT || path.join(__dirname, '..', 'e2e-dist', 'signature-shots')
const PREFIX = process.argv[2] || 'shot'
mkdirSync(OUT, { recursive: true })
const AXE = readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8')

const SHOTS = (process.env.SHOTS || 'home,profile,signin,account,split,discover').split(',')
const SCREENS = {
  home: { url: '/app', ready: '[data-testid="clique-row"]' },
  profile: { url: '/app/profile', ready: '[data-testid="profile-header"]' },
  signin: { url: '/sign-in', ready: 'form' },
  account: { url: '/app/account', ready: 'h1' },
  split: { url: '/app/split', ready: 'h1' },
  discover: { url: '/app/discover', ready: 'h1' },
  // SP-UX-001 work package F: profile identity, the Shared tab and My Split (?h= picks the harness state).
  'profile-own': { url: '/app/profile', ready: '[data-testid="profile-header"]', full: true },
  'profile-other': { url: '/app/u/priya', ready: '[data-testid="profile-header"]', full: true },
  'profile-shared': { url: '/app/profile?tab=shared', ready: '[data-testid="shared-item"]', full: true },
  'profile-shared-empty': { url: '/app/profile?tab=shared&h=early', ready: '[data-testid="profile-shared-empty"]', prep: "document.querySelector('[data-testid=\"profile-tabs\"]').scrollIntoView({ block: 'start' }); window.scrollBy(0, -80)" },
  'split-unified': { url: '/app/split', ready: '[data-testid="split-points-hero"]', full: true },
  'split-early': { url: '/app/split?h=early', ready: '[data-testid="split-points-hero"]', full: true },
  'split-legacy': { url: '/app/split?h=legacy', ready: '[data-testid="split-points-hero"]', full: true },
  'split-panel-1': { url: '/app/split', ready: '[data-testid="split-insights"]', prep: "(() => { const c = document.querySelector('[data-testid=\"split-insights\"]'); c.scrollIntoView({ block: 'center' }); const k = c.children[0]; c.scrollLeft = k.offsetLeft - c.offsetLeft - 16; })()" },
  'split-panel-2': { url: '/app/split', ready: '[data-testid="split-insights"]', prep: "(() => { const c = document.querySelector('[data-testid=\"split-insights\"]'); c.scrollIntoView({ block: 'center' }); const k = c.children[1]; c.scrollLeft = k.offsetLeft - c.offsetLeft - 16; })()" },
  'split-panel-3': { url: '/app/split', ready: '[data-testid="split-insights"]', prep: "(() => { const c = document.querySelector('[data-testid=\"split-insights\"]'); c.scrollIntoView({ block: 'center' }); const k = c.children[2]; c.scrollLeft = k.offsetLeft - c.offsetLeft - 16; })()" },
}
const WIDTHS = [
  { label: '390', viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
  { label: '1440', viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 },
]

;(async () => {
  const browser = await chromium.launch()
  let failures = 0
  for (const w of WIDTHS) {
    const { label, ...opts } = w
    const context = await browser.newContext({ ...opts, reducedMotion: 'reduce' })
    for (const name of SHOTS) {
      const s = SCREENS[name]
      const page = await context.newPage()
      const errors = []
      page.on('pageerror', (e) => errors.push(String(e)))
      await page.goto(BASE + s.url)
      await page.waitForSelector(s.ready, { timeout: 15000 }).catch(() => errors.push(`not ready: ${s.ready}`))
      await page.waitForLoadState('networkidle').catch(() => {})
      if (s.prep) await page.evaluate(s.prep)
      await page.waitForTimeout(700)
      const wide = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)
      // UX-08: every rendered avatar box is square (within 0.5px).
      const crooked = await page.evaluate(() =>
        [...document.querySelectorAll('[data-avatar]')]
          .map((el) => el.getBoundingClientRect())
          .filter((r) => r.width > 0 && Math.abs(r.width - r.height) > 0.5)
          .map((r) => `${r.width.toFixed(1)}x${r.height.toFixed(1)}`),
      )
      if (crooked.length > 0) errors.push(`avatars not square: ${crooked.join(', ')}`)
      await page.screenshot({ path: path.join(OUT, `${PREFIX}-${name}-${label}.png`) })
      if (s.full) await page.screenshot({ path: path.join(OUT, `${PREFIX}-${name}-${label}-full.png`), fullPage: true })
      await page.addScriptTag({ content: AXE })
      const violations = await page.evaluate(async () => {
        // eslint-disable-next-line no-undef
        const r = await axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] } })
        return r.violations.map((v) => `${v.id} (${v.nodes.length}): ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}`)
      })
      const ok = errors.length === 0 && !wide && violations.length === 0
      if (!ok) failures++
      console.log(`${ok ? 'PASS' : 'FAIL'}  ${name} at ${label}${wide ? ' scrolls sideways;' : ''} ${errors.join('; ').slice(0, 300)}`)
      for (const v of violations) console.log(`      axe ${v}`)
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
