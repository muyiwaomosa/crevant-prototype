'use strict'
/**
 * Onboarding correction: a new member sees four full-screen welcome screens (src/app/welcomeScreens.tsx) once, before
 * the name step. The journeys written before them sign up many new members and go straight on to the name step; this
 * preload (scripts/e2e/auth-journey.sh and production-schema-compat.sh, `node --require`) registers a Playwright
 * locator handler on every page: when the first-run welcome screens cover what a journey is about to act on or waits
 * for, it walks them as a member would (Next three times, then "Let's get started"). The replay from Help
 * (/app/welcome) is not touched.
 *
 * The registration journey checks the screens itself: it calls `globalThis.welcomeScreens?.pause(page)` first and
 * `resume(page)` afterwards. Without the preload these are no-ops. The same preload skips the optional profile
 * picture step at the end of first run (below).
 */
const playwright = require('playwright')

const WELCOME = '[data-testid="welcome-screens"][data-first-run="true"]'
const done = new WeakMap() // page -> its registration in progress
const handlers = new WeakMap() // page -> the locator registered

async function walk(region) {
  for (let i = 0; i < 4; i++) {
    const start = region.getByRole('button', { name: "Let's get started" })
    if (await start.isVisible().catch(() => false)) {
      await start.click()
      return
    }
    await region.getByRole('button', { name: 'Next' }).click()
  }
}

// Founder profile directive (B3): first run now ends with an optional profile picture step. The journeys written
// before it go straight on to Discover, so the same preload answers it as a member who skips it would ("I'll do this
// later"). A journey that checks the step itself calls `globalThis.firstRunPhoto?.pause(page)` and `resume(page)`.
const PHOTO = '[data-testid="first-run-photo"]'
const photoHandlers = new WeakMap() // page -> the locator registered
const photoPaused = new WeakSet()

async function handlePhoto(page) {
  const region = page.locator(PHOTO)
  photoHandlers.set(page, region)
  await page.addLocatorHandler(region, async () => {
    await region.getByRole('button', { name: "I'll do this later" }).click()
  })
}

async function handle(page) {
  const region = page.locator(WELCOME)
  handlers.set(page, region)
  await page.addLocatorHandler(region, async () => walk(region))
  if (!photoHandlers.has(page)) await handlePhoto(page)
}

function watch(page) {
  if (!done.has(page)) done.set(page, handle(page))
  return done.get(page)
}

const paused = new WeakSet()

globalThis.welcomeScreens = {
  /** Turns the handler off on this page, so the journey can check the screens itself. */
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

globalThis.firstRunPhoto = {
  /** Turns the photo step handler off on this page, so the journey can check the step itself. */
  async pause(page) {
    if (!done.has(page) || photoPaused.has(page)) return
    await done.get(page)
    photoPaused.add(page)
    await page.removeLocatorHandler(photoHandlers.get(page))
  },
  /** Turns it back on. */
  async resume(page) {
    if (!photoPaused.has(page)) return
    photoPaused.delete(page)
    await handlePhoto(page)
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
