'use strict'
/**
 * Onboarding correction: a new member sees four full-screen welcome screens (src/app/welcomeScreens.tsx) once, before
 * the name step. The journeys written before them sign up many new members and go straight on to the name step; this
 * preload (scripts/e2e/auth-journey.sh and production-schema-compat.sh, `node --require`) walks the first-run welcome
 * screens as a member would (Next until the last screen, then "Let's get started") whenever they appear on a page.
 * The replay from Help (/app/welcome) is not touched.
 *
 * It watches the page with a MutationObserver (an init script) that calls an exposed binding, rather than a Playwright
 * locator handler: journeys often wait on several locators at once (`Promise.race([a.waitFor(), b.waitFor()])`), and
 * two actions reaching Playwright's locator-handler checkpoint together can each trigger the handler while only one
 * of them is ever released, so the other waits out its whole timeout. The welcome gate renders nothing else while it
 * is up, so a journey's next step simply waits until the walk is done.
 *
 * The registration journey checks the screens itself: it calls `globalThis.welcomeScreens?.pause(page)` first and
 * `resume(page)` afterwards. Without the preload these are no-ops.
 */
const playwright = require('playwright')

const WELCOME = '[data-testid="welcome-screens"][data-first-run="true"]'
const BINDING = '__splitpostWelcomeShown'

const paused = new WeakSet() // pages whose journey checks the screens itself
const walking = new WeakMap() // page -> the walk in progress
const ready = new WeakSet() // contexts already watching

// In the page: tell the preload each time a first-run welcome region is added.
const WATCH = `(() => {
  const seen = new WeakSet()
  const check = () => {
    const el = document.querySelector(${JSON.stringify(WELCOME)})
    if (el && !seen.has(el)) { seen.add(el); window[${JSON.stringify(BINDING)}]?.().catch?.(() => {}) }
  }
  new MutationObserver(check).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-first-run'] })
})()`

async function walkOnce(page) {
  const region = page.locator(WELCOME)
  for (let i = 0; i < 12; i++) {
    if (paused.has(page) || page.isClosed()) return
    if (!(await region.isVisible().catch(() => false))) return
    const start = region.getByRole('button', { name: "Let's get started" })
    if (await start.isVisible().catch(() => false)) {
      await start.click({ timeout: 5000 }).catch(() => {})
    } else {
      await region.getByRole('button', { name: 'Next' }).click({ timeout: 5000 }).catch(() => {})
    }
  }
}

/** One walk at a time per page; a second call joins the walk under way. */
function walk(page) {
  if (paused.has(page) || page.isClosed()) return Promise.resolve()
  if (!walking.has(page)) walking.set(page, walkOnce(page).finally(() => walking.delete(page)))
  return walking.get(page)
}

async function watchContext(ctx) {
  if (ready.has(ctx)) return
  ready.add(ctx)
  await ctx.exposeBinding(BINDING, ({ page }) => {
    // Not awaited by the page: the walk clicks in that page.
    if (page) walk(page).catch(() => {})
  })
  await ctx.addInitScript(WATCH)
}

globalThis.welcomeScreens = {
  /** Stops walking the screens on this page, so the journey can check them itself. */
  async pause(page) {
    paused.add(page)
    await walking.get(page)
  },
  /** Walks them again, starting with any on the page now. */
  async resume(page) {
    if (!paused.has(page)) return
    paused.delete(page)
    await walk(page)
  },
}

for (const type of [playwright.chromium, playwright.firefox, playwright.webkit]) {
  const launch = type.launch.bind(type)
  type.launch = async (...a) => {
    const browser = await launch(...a)
    const newContext = browser.newContext.bind(browser)
    browser.newContext = async (...b) => {
      const ctx = await newContext(...b)
      await watchContext(ctx)
      return ctx
    }
    const newPage = browser.newPage.bind(browser)
    browser.newPage = async (...b) => {
      const p = await newPage(...b)
      await watchContext(p.context())
      return p
    }
    return browser
  }
}
