'use strict'
/**
 * SP-ACT-001 R2.8: the first-follow and first-points moments are a non-modal panel that floats above the page until
 * the member closes it. A member reads it and closes it; the journeys written before it existed do not know it is there,
 * so this preload (scripts/e2e/auth-journey.sh, `node --require`) registers a Playwright locator handler on every page:
 * when a moment covers something a journey is about to act on, its Close button is pressed, as a member could.
 *
 * Playwright also gives the handler a turn while a journey waits on a locator, so a journey that checks a moment itself
 * (social, relationships, loyalty reading) calls `globalThis.educationMoments?.pause(page)` before the step that makes the moment
 * appear, checks it, closes it with Escape as a member could, then calls `resume(page)`. Without the preload these are
 * no-ops and the journey still runs.
 */
const playwright = require('playwright')

const MOMENT = '[data-testid="education-first-follow"], [data-testid="education-first-points"]'
const done = new WeakMap() // page -> its registration in progress (the 'page' event and newPage both ask)
const handlers = new WeakMap() // page -> the locator registered (removing needs the same one)

async function handle(page) {
  const moment = page.locator(MOMENT)
  handlers.set(page, moment)
  // The moment's own Close button, clicked by event: Escape would also close an open sheet or dialog, and a pointer
  // click could land on whatever is on top. Nothing else on the page is touched.
  await page.addLocatorHandler(moment, async () => {
    await moment.getByRole('button', { name: /^Close: / }).dispatchEvent('click')
  })
}

function watch(page) {
  if (!done.has(page)) done.set(page, handle(page))
  return done.get(page)
}

const paused = new WeakSet()

globalThis.educationMoments = {
  /** Turns the handler off on this page, so the journey sees the moment it is checking (and closes it itself). */
  async pause(page) {
    if (!done.has(page) || paused.has(page)) return
    await done.get(page)
    paused.add(page)
    await page.removeLocatorHandler(handlers.get(page))
  },
  /** Turns it back on. */
  async resume(page) {
    if (!paused.has(page)) return
    paused.delete(page)
    await handle(page)
  },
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
