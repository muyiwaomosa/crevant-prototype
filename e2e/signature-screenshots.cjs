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
// SP-UX-001 C and E: each `act` opens the state to photograph (a sheet, the inline comments).
const openPostControl = (text, testId) => async (page) => {
  const card = page.locator('[data-testid="post"]', { hasText: text }).first()
  await card.scrollIntoViewIfNeeded()
  await card.locator(`[data-testid="${testId}"]`).click()
}
const SCREENS = {
  home: { url: '/app', ready: '[data-testid="clique-row"]' },
  score: { url: '/app', ready: '[data-testid="score-chip"]', act: async (page) => page.click('[data-testid="score-chip"]'), after: '[role="dialog"]' },
  share: { url: '/app', ready: '[data-testid="post"]', act: openPostControl('Golden hour', 'share-action'), after: '[data-testid="share-sheet"]' },
  comments: {
    url: '/app',
    ready: '[data-testid="post"]',
    act: async (page) => {
      await openPostControl('strength sessions', 'comment-toggle')(page)
      await page.waitForSelector('[data-testid="inline-comment"]')
      await page.locator('[data-testid="inline-comments"]').evaluate((el) => el.closest('[data-testid="post"]').scrollIntoView({ block: 'center' }))
    },
    after: '[data-testid="inline-comments"] textarea',
  },
  'post-insights': { url: '/app', ready: '[data-testid="post"]', act: openPostControl('Pepper soup', 'post-views'), after: '[data-testid="audience-figures"]' },
  'post-insights-quiet': { url: '/app?quiet=1', ready: '[data-testid="post"]', act: openPostControl('Pepper soup', 'post-views'), after: '[data-testid="insights-suppressed"]' },
  audience: {
    url: '/app/insights',
    ready: '[data-testid="audience-summary"]',
    act: async (page) => page.locator('[data-testid="audience-summary-section"]').evaluate((el) => el.scrollIntoView({ block: 'start' })),
  },
  profile: { url: '/app/profile', ready: '[data-testid="profile-header"]' },
  signin: { url: '/sign-in', ready: 'form' },
  register: { url: '/register/0123456789abcdef', ready: 'form' },
  setpassword: { url: '/auth/set-password', ready: 'form' },
  account: { url: '/app/account', ready: 'h1' },
  split: { url: '/app/split', ready: 'h1' },
  discover: { url: '/app/discover', ready: 'h1' },
  // SP-UX-001 B: the welcome (once per account), setup, the tour and its replays.
  'welcome-1': { url: '/app?sp=welcome', ready: '[data-testid="welcome"]' },
  'welcome-2': { url: '/app?sp=welcome', ready: '[data-testid="welcome"]', steps: ['next'] },
  'welcome-3': { url: '/app?sp=welcome', ready: '[data-testid="welcome"]', steps: ['next', 'next'] },
  'welcome-4': { url: '/app?sp=welcome', ready: '[data-testid="welcome"]', steps: ['next', 'next', 'next'] },
  'welcome-5': { url: '/app?sp=welcome', ready: '[data-testid="welcome"]', steps: ['next', 'next', 'next', 'next'] },
  setup: { url: '/app?sp=welcome', ready: '[data-testid="welcome"]', steps: ['skip'], then: 'form' },
  'tour-offer': { url: '/app?sp=tour', ready: '[data-testid="home-tour-entry"]' },
  'tour-1': { url: '/app?sp=tour', ready: '[data-testid="home-tour-entry"]', steps: ['start'] },
  'tour-2': { url: '/app?sp=tour', ready: '[data-testid="home-tour-entry"]', steps: ['start', 'tnext'] },
  'tour-5': { url: '/app?sp=tour', ready: '[data-testid="home-tour-entry"]', steps: ['start', 'tnext', 'tnext', 'tnext', 'tnext'] },
  'tour-6': { url: '/app?sp=tour', ready: '[data-testid="home-tour-entry"]', steps: ['start', 'tnext', 'tnext', 'tnext', 'tnext', 'tnext'] },
  'tour-7': { url: '/app?sp=tour', ready: '[data-testid="home-tour-entry"]', steps: ['start', 'tnext', 'tnext', 'tnext', 'tnext', 'tnext', 'tnext'] },
  'tour-8': { url: '/app?sp=tour', ready: '[data-testid="home-tour-entry"]', steps: ['start', 'tnext', 'tnext', 'tnext', 'tnext', 'tnext', 'tnext', 'tnext'] },
  'tour-5-nofigures': { url: '/app?sp=nofigures', ready: '[data-testid="home-tour-entry"]', steps: ['start', 'tnext', 'tnext', 'tnext', 'tnext'] },
  'tour-done': { url: '/app?sp=tour', ready: '[data-testid="home-tour-entry"]', steps: ['notnow'] },
  help: { url: '/app/help', ready: '[data-testid="help-tour"]' },
  'account-replays': { url: '/app/account', ready: '[data-testid="help-tour"]' },
  'welcome-replay': { url: '/app/welcome', ready: '[data-testid="welcome"]' },
  'official-welcome': { url: '/app?sp=official', ready: '[data-testid="official-welcome"]' },
  // SP-UX-001 D: progressive Discovery and the composer's topic prompt.
  'discover-tiers': { url: '/app/discover?sp=tiers', ready: '[data-testid="for-you-creators"]', full: true },
  'discover-tier2': { url: '/app/discover?sp=tier2', ready: '[data-testid="for-you-creators"]', full: true },
  'discover-follows-everyone': { url: '/app/discover?sp=follows_everyone', ready: '[data-testid="for-you-empty"]' },
  'discover-no-recent-posts': { url: '/app/discover?sp=no_recent_posts', ready: '[data-testid="for-you-creators"]', full: true },
  'discover-no-topics': { url: '/app/discover?sp=no_topics', ready: '[data-testid="for-you-creators"]', full: true },
  composer: { url: '/app/new', ready: '[data-testid="topic-prompt"]' },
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
const STEP = {
  next: (page) => page.getByRole('button', { name: /^Next/ }).click(),
  skip: (page) => page.getByRole('button', { name: 'Skip' }).click(),
  start: (page) => page.getByRole('button', { name: /Start the tour/ }).click(),
  tnext: (page) => page.locator('[data-testid="app-tour"]').getByRole('button', { name: 'Next' }).click(),
  notnow: (page) => page.getByRole('button', { name: 'Not now' }).click(),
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
      for (const step of s.steps ?? []) {
        await STEP[step](page).catch((e) => errors.push(`step ${step}: ${String(e).slice(0, 120)}`))
        await page.waitForTimeout(250)
      }
      if (s.then) await page.waitForSelector(s.then, { timeout: 15000 }).catch(() => errors.push(`not ready: ${s.then}`))
      if (s.steps) await page.waitForTimeout(500)
      if (s.act) {
        await s.act(page).catch((e) => errors.push(`act: ${String(e).slice(0, 160)}`))
        if (s.after) await page.waitForSelector(s.after, { timeout: 8000 }).catch(() => errors.push(`not shown: ${s.after}`))
        await page.waitForTimeout(500)
      }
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
