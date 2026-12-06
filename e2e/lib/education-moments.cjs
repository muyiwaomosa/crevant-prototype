'use strict'
/**
 * SP-ACT-001 R2.8: the first-follow and first-points moments are a non-modal panel that floats above the page until
 * the member closes it. A member reads it and closes it; the journeys written before it existed do not know it is there,
 * so this preload (scripts/e2e/auth-journey.sh, `node --require`) registers a Playwright locator handler on every page:
 * when a moment covers something a journey is about to act on, it is closed with Escape, as a member could.
 *
 * Only an action that needs the page underneath triggers it. Reading the moment (waitFor, count, innerText) does not,
 * so the journeys that check the moments themselves (social and loyalty reading) still see them, and close them with
 * Escape through the keyboard, which does not trigger the handler either.
 */
const playwright = require('playwright')

const MOMENT = '[data-testid="education-first-follow"], [data-testid="education-first-points"]'
const done = new WeakSet()

async function watch(page) {
  if (done.has(page)) return
  done.add(page)
  await page.addLocatorHandler(page.locator(MOMENT), async () => {
    await page.keyboard.press('Escape')
  })
}

function wrapContext(ctx) {
  ctx.on('page', (p) => { watch(p).catch(() => {}) })
  const newPage = ctx.newPage.bind(ctx)
  ctx.newPage = async (...a) => { const p = await newPage(...a); await watch(p); return p }
  return ctx
}

for (const type of [playwright.chromium, playwright.firefox, playwright.webkit]) {
  const launch = type.launch.bind(type)
  type.launch = async (...a) => {
    const browser = await launch(...a)
    const newContext = browser.newContext.bind(browser)
    browser.newContext = async (...b) => wrapContext(await newContext(...b))
    const newPage = browser.newPage.bind(browser)
    browser.newPage = async (...b) => { const p = await newPage(...b); await watch(p); return p }
    return browser
  }
}
