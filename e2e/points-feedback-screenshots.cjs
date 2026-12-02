// TEST ONLY: SP-UX-002 UX-41 real-time Connection Points feedback, in the
// real members area mounted by the Connection harness (e2e/harness/connection,
// sample values, never deployed). Run through
// scripts/e2e/points-feedback-screenshots.sh.
// At 360, 390, 768, 1024 and 1440 px: every scenario runs axe (WCAG 2.2 AA),
// checks there is no sideways scrolling and no page error, and is photographed
// into SCREENSHOT_DIR (default e2e-dist/points-feedback, never committed).
'use strict'
const { chromium } = require('playwright')
const path = require('node:path')
const { mkdirSync, readFileSync } = require('node:fs')

const BASE = process.env.HARNESS_URL
if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(BASE || '')) throw new Error('Set HARNESS_URL to the local harness, for example http://127.0.0.1:4182')
const OUT = process.env.SCREENSHOT_DIR || path.join(__dirname, '..', 'e2e-dist', 'points-feedback')
mkdirSync(OUT, { recursive: true })
const AXE = readFileSync(path.join(__dirname, '..', 'node_modules', 'axe-core', 'axe.min.js'), 'utf8')
const PAUSED_CHIP = 'Points are paused right now. Your activity still counts as engagement, but no points are being recorded.'
const PAUSED_PAGE = "Connection Points are paused. Nothing is being added to your score while they're paused."

const first = (page) => page.locator('[data-testid="post"]').first()
const value = (page, id) => page.locator(`[data-testid="${id}"]`).first().getAttribute('data-value').then(Number)
async function expectEq(actual, expected, what) {
  if (actual !== expected) throw new Error(`${what}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`)
}
async function none(page, id, what) {
  const n = await page.locator(`[data-testid="${id}"]`).count()
  if (n > 0) throw new Error(`${what}: ${id} is showing`)
}
async function topOf(page, locator) {
  await locator.evaluate((el) => window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 70))
}

const SCENARIOS = [
  {
    name: 'save-float',
    url: '/app',
    act: async (page) => {
      const before = await value(page, 'connection-score')
      await topOf(page, first(page))
      await first(page).getByRole('button', { name: 'Save' }).click()
      const float = page.locator('[data-testid="cp-float"]')
      await float.waitFor({ timeout: 5000 })
      const row = await page.evaluate(() => window.__ledger[0])
      await expectEq(await float.textContent(), `+${row.points} CP`, 'the float is the ledger amount')
      await page.waitForSelector('[data-testid="points-session"]')
      await page.waitForFunction((n) => Number(document.querySelector('[data-testid="connection-score"]').getAttribute('data-value')) === n, before + row.points)
    },
  },
  {
    name: 'like-no-points',
    url: '/app',
    act: async (page) => {
      const post = page.locator('[data-testid="post"]').nth(2)
      await topOf(page, post)
      await post.getByRole('button', { name: /^Like/ }).click()
      await page.waitForTimeout(1200)
      await none(page, 'cp-float', 'after a like')
      await none(page, 'points-session', 'after a like')
    },
  },
  {
    name: 'level-milestone',
    url: '/app?score=2490',
    act: async (page) => {
      await topOf(page, first(page))
      await first(page).getByRole('button', { name: 'Save' }).click()
      await page.waitForSelector('[data-testid="score-chip"][data-milestone]')
      if ((await page.locator('[role="dialog"]').count()) > 0) throw new Error('a milestone opened a dialog')
      await page.evaluate(() => window.scrollTo(0, 0))
    },
  },
  {
    name: 'pending-apart',
    url: '/app?pending=1',
    ready: '[data-testid="points-pending"]',
    act: async (page) => {
      await expectEq(await value(page, 'connection-score'), 1234, 'pending is not in the score')
    },
  },
  {
    name: 'same-balance-split',
    url: '/app',
    act: async (page) => {
      await topOf(page, first(page))
      await first(page).getByRole('button', { name: 'Save' }).click()
      await page.waitForSelector('[data-testid="points-session"]')
      const chip = await value(page, 'connection-score')
      await page.locator('[data-testid="score-chip"]').click()
      await page.getByRole('link', { name: 'Open My Split' }).click()
      await page.waitForSelector('[data-testid="split-connection-total"]')
      await expectEq(await value(page, 'split-connection-total'), chip, 'My Split shows the chip balance')
    },
  },
  {
    name: 'same-balance-boost',
    url: '/app',
    act: async (page) => {
      await topOf(page, first(page))
      await first(page).getByRole('button', { name: 'Save' }).click()
      await page.waitForSelector('[data-testid="points-session"]')
      const chip = await value(page, 'connection-score')
      await page.locator('[data-testid="score-chip"]').click()
      await page.getByRole('link', { name: 'Open My Split' }).click()
      await page.getByRole('link', { name: 'Boost your score' }).first().click()
      await page.waitForSelector('[data-testid="boost-score"]')
      await expectEq(await value(page, 'boost-score'), chip, 'Boost shows the chip balance')
    },
  },
  {
    name: 'paused-home',
    url: '/app?paused=1&pending=1',
    ready: '[data-testid="connection-paused"]',
    act: async (page) => {
      const label = await page.locator('[data-testid="connection-paused"] .sr-only').textContent()
      await expectEq(label, PAUSED_CHIP, 'paused chip wording')
      await topOf(page, first(page))
      await first(page).getByRole('button', { name: 'Save' }).click()
      await page.waitForTimeout(1200)
      for (const id of ['cp-float', 'points-session', 'points-pending', 'connection-today-chip', 'recognition']) await none(page, id, 'while paused')
    },
  },
  {
    name: 'paused-split',
    url: '/app/split?paused=1&pending=1',
    ready: '[data-testid="points-paused"]',
    act: async (page) => {
      await expectEq(await page.locator('[data-testid="points-paused"]').textContent(), PAUSED_PAGE, 'paused My Split wording')
      await none(page, 'points-pending-note', 'My Split while paused')
    },
  },
  {
    name: 'paused-boost',
    url: '/app/boost?paused=1',
    ready: '[data-testid="boost-hero-paused"]',
    act: async (page) => {
      await expectEq(await page.locator('[data-testid="boost-hero-paused"]').textContent(), PAUSED_PAGE, 'paused Boost wording')
    },
  },
  {
    name: 'reduced-motion',
    url: '/app',
    reduce: true,
    act: async (page) => {
      await topOf(page, first(page))
      await first(page).getByRole('button', { name: 'Save' }).click()
      await page.waitForSelector('[data-testid="recognition"]')
      await none(page, 'cp-float', 'with reduced motion')
    },
  },
]
const WIDTHS = [
  { width: 360, height: 760 },
  { width: 390, height: 844 },
  { width: 768, height: 1000 },
  { width: 1024, height: 900 },
  { width: 1440, height: 1000 },
]

;(async () => {
  const browser = await chromium.launch()
  let failures = 0
  const fail = (msg) => {
    failures++
    console.log(`FAIL  ${msg}`)
  }
  for (const w of WIDTHS) {
    for (const reduce of [false, true]) {
      const context = await browser.newContext({ viewport: w, deviceScaleFactor: 2, reducedMotion: reduce ? 'reduce' : 'no-preference' })
      for (const s of SCENARIOS.filter((x) => Boolean(x.reduce) === reduce)) {
        const page = await context.newPage()
        const errors = []
        page.on('pageerror', (e) => errors.push(String(e)))
        const at = `${s.name} at ${w.width}px`
        try {
          await page.goto(BASE + s.url)
          await page.waitForSelector(s.ready || '[data-testid="connection-card"]', { timeout: 15000 })
          await page.waitForTimeout(400)
          if (s.act) await s.act(page)
          await page.waitForTimeout(150)
          const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
          if (wide > 0) fail(`${at} scrolls sideways by ${wide}px`)
          if (errors.length > 0) fail(`${at}: ${errors.join('; ')}`)
          await page.screenshot({ path: path.join(OUT, `ux41-${s.name}-${w.width}.png`) })
          // The float fades in and out; axe checks its colours at full strength (mid-fade it would read as low contrast).
          await page.addStyleTag({ content: '[data-testid="cp-float"]{animation:none!important;opacity:1!important}' })
          await page.evaluate(AXE)
          const v = await page.evaluate(async () =>
            (await window.axe.run({ exclude: [['[data-testid="post-tile"]']] }, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] })).violations.map(
              (x) => `${x.id} x${x.nodes.length} [${x.nodes.map((n) => n.target.join(' ')).join('; ').slice(0, 160)}]`,
            ),
          )
          if (v.length > 0) fail(`${at} axe: ${v.join(' | ')}`)
          else console.log(`PASS  ${at}: checks, axe WCAG 2.2 AA, no sideways scroll`)
        } catch (e) {
          fail(`${at}: ${e.message.split('\n')[0]}`)
        }
        await page.close()
      }
      await context.close()
    }
  }
  await browser.close()
  if (failures > 0) {
    console.log(`${failures} failure(s)`)
    process.exit(1)
  }
  console.log(`All UX-41 scenarios passed; screens in ${OUT}`)
})()
