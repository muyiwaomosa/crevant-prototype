'use strict'
/**
 * SP-ACT-001 hosted browser acceptance (docs/sp-act-001/STAGING-APPLY.md section 3), against the hosted staging app
 * only, at 1280x800 (desktop) and as an iPhone 13 (mobile). Run by the workflow "Staging acceptance" (suite browser)
 * after scripts/db/staging-acceptance-accounts.sql has seeded the test accounts, which it removes afterwards:
 *
 *   STAGING_VERCEL_BYPASS_SECRET=... STAGING_ACCEPTANCE_PASSWORD=... REGISTER_CODE=... node e2e/hosted/sp-act-001.hosted.cjs
 *
 * Optional: REQUIRED_POLICIES (ops.required_policies() as JSON, or null), SAMPLE_CREATOR_USERNAME and SAMPLE_POST_ID
 * (an active sample creator and one of its published posts), RESULTS_DIR (default e2e-hosted-results: screenshots,
 * results.json and results.md, nothing else).
 *
 * The Vercel protection bypass secret is project-wide, so it goes to the approved staging host only:
 *   - the app's address is the constant STAGING_HOST below (https); STAGING_URL, if set, must name exactly it;
 *   - the header is added per request by context.route, and only when the request's host is exactly STAGING_HOST; the
 *     request is fetched without following redirects (maxRedirects 0), so the header never follows a redirect, and the
 *     answer must come from STAGING_HOST; the Supabase API, fonts and every other host get the request untouched;
 *   - no context-wide headers, no bypass cookie, no service workers (every request passes the route);
 *   - a main-frame navigation to any other host fails the run;
 *   - nothing is recorded but screenshots: no recording of the session (no HAR file and no video), and no request headers, bodies or console output
 *     are printed or saved.
 * A first check (before any browser) proves the bypass works: the staging root with the header is 200 and the app's
 * page; without it, Vercel's protection answers. Only the two status codes are reported.
 *
 * Changes on staging: none from the visitor rows (the funnel recording call is answered locally, so no funnel row is
 * written; row 3's sign-up request is answered locally, so no account or email is made). The signed-in rows act as
 * the seeded test accounts only (follows, a Clique, interests, a post by the test creator, a read and its award);
 * all of it goes with the accounts when the workflow removes them.
 *
 * Rows: 1, 2, 3, 5, 8, 9, 10, 12, 13, 19, 20, 21, 22, 26 and About sample creators, each pass, fail or skip (with the
 * reason), per viewport. Rows 4, 6, 7 and 11 need a real email (a confirmation link, an existing address's sign-in
 * email, a confirmed account that never finished joining, a registration from a shared post): founder, by hand.
 * Exit 1 if any row fails.
 */
const { chromium, devices } = require('playwright')
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const { attachPhoto } = require('../lib/visual-post.cjs')

const STAGING_HOST = 'splitpost-app-git-staging-crevant.vercel.app'
const APP = `https://${STAGING_HOST}`
const BYPASS_HEADER = 'x-vercel-protection-bypass'

if (process.env.STAGING_URL && new URL(process.env.STAGING_URL).host !== STAGING_HOST) {
  console.error(`Refusing: STAGING_URL is not https://${STAGING_HOST}`)
  process.exit(1)
}
if (process.env.STAGING_URL && new URL(process.env.STAGING_URL).protocol !== 'https:') {
  console.error('Refusing: STAGING_URL is not https')
  process.exit(1)
}
const need = (k) => {
  const v = process.env[k]
  if (!v) {
    console.error(`Missing ${k}`)
    process.exit(1)
  }
  return v
}
const SECRET = need('STAGING_VERCEL_BYPASS_SECRET')
const PASSWORD = need('STAGING_ACCEPTANCE_PASSWORD')
// Not passed on to anything this script starts.
delete process.env.STAGING_VERCEL_BYPASS_SECRET
delete process.env.STAGING_ACCEPTANCE_PASSWORD
const REGISTER_CODE = (process.env.REGISTER_CODE || '').trim()
const REQUIRED = (() => {
  try {
    return JSON.parse(process.env.REQUIRED_POLICIES || 'null')
  } catch {
    return null
  }
})()
const SAMPLE_USER = (process.env.SAMPLE_CREATOR_USERNAME || '').trim()
const SAMPLE_POST = (process.env.SAMPLE_POST_ID || '').trim()
const OUT = path.resolve(process.env.RESULTS_DIR || 'e2e-hosted-results')
fs.mkdirSync(OUT, { recursive: true })

const CREATOR = { email: 'acceptance-creator@staging-acceptance.invalid', username: 'acceptance_creator', name: 'Acceptance Creator' }
const FRESH = {
  desktop: { email: 'acceptance-fresh-desktop@staging-acceptance.invalid', name: 'Acceptance Desktop' },
  mobile: { email: 'acceptance-fresh-mobile@staging-acceptance.invalid', name: 'Acceptance Mobile' },
}
const UNCONFIRMED = 'acceptance-unconfirmed@staging-acceptance.invalid'
const VIEWPORTS = {
  desktop: { viewport: { width: 1280, height: 800 } },
  mobile: { ...devices['iPhone 13'] },
}
const RUN = crypto.randomBytes(3).toString('hex')
const flat = (s) => String(s ?? '').replace(/\s+/g, ' ').trim()
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

// ---------------------------------------------------------------------------
// Results: one entry per row and viewport.
const results = []
const offHost = []
function record(row, viewport, outcome, detail) {
  results.push({ row: String(row), viewport, outcome, detail: flat(detail).slice(0, 300) })
  console.log(`${outcome.toUpperCase().padEnd(4)}  row ${row} (${viewport})${detail ? `: ${flat(detail).slice(0, 300)}` : ''}`)
}
async function shot(page, viewport, row, what) {
  const file = path.join(OUT, `${viewport}-row${row}-${what}.png`.replace(/[^a-z0-9.-]+/gi, '-'))
  await page.screenshot({ path: file, fullPage: false }).catch(() => {})
}
// A row: its own checks; an exception is a fail with its message (never headers or bodies).
async function row(n, viewport, page, what, fn) {
  try {
    const r = await fn()
    const [outcome, detail] = Array.isArray(r) ? r : [r ? 'pass' : 'fail', '']
    if (page) await shot(page, viewport, n, what)
    record(n, viewport, outcome, detail)
  } catch (e) {
    if (page) await shot(page, viewport, n, `${what}-error`)
    record(n, viewport, 'fail', `${what}: ${String(e && e.message ? e.message : e).split('\n')[0]}`)
  }
}

// ---------------------------------------------------------------------------
// The bypass, to the approved host only.
async function guardedContext(browser, viewport) {
  const ctx = await browser.newContext({ ...VIEWPORTS[viewport], serviceWorkers: 'block', locale: 'en-CA' })
  await ctx.route('**/*', async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    // R1.8: the funnel recording call is answered here, so the acceptance writes no funnel row.
    if (url.pathname.endsWith('/rest/v1/rpc/app_record_funnel_event')) {
      return route.fulfill({ status: 200, contentType: 'application/json', body: 'false' })
    }
    if (url.protocol === 'https:' && url.host === STAGING_HOST) {
      const response = await route.fetch({ headers: { ...request.headers(), [BYPASS_HEADER]: SECRET }, maxRedirects: 0 })
      if (new URL(response.url()).host !== STAGING_HOST) {
        offHost.push('a response with the bypass header came from another host')
        return route.abort()
      }
      return route.fulfill({ response })
    }
    return route.continue()
  })
  ctx.on('page', (p) => watchPage(p))
  return ctx
}
function watchPage(page) {
  page.on('framenavigated', (frame) => {
    if (frame !== page.mainFrame()) return
    const u = frame.url()
    if (u === 'about:blank') return
    const url = new URL(u)
    if (url.host !== STAGING_HOST || url.protocol !== 'https:') offHost.push(`the page went to another host (${url.host})`)
  })
}
async function newPage(ctx) {
  const page = await ctx.newPage()
  page.setDefaultTimeout(20000)
  return page
}

async function bypassWorks() {
  const withHeader = await fetch(`${APP}/`, { headers: { [BYPASS_HEADER]: SECRET }, redirect: 'manual' })
  const html = withHeader.status === 200 ? await withHeader.text() : ''
  const appPage = /<!doctype html>/i.test(html) && html.includes('<div id="root"></div>')
  const without = await fetch(`${APP}/`, { redirect: 'manual' })
  await without.arrayBuffer().catch(() => {})
  const loc = without.headers.get('location') || ''
  const protectedAnswer = [401, 403].includes(without.status) ||
    (without.status >= 300 && without.status < 400 && /^https:\/\/vercel\.com\//.test(loc))
  const detail = `with the header ${withHeader.status}${appPage ? ' (the app)' : ''}; without it ${without.status}`
  return [withHeader.status === 200 && appPage && protectedAnswer ? 'pass' : 'fail', detail]
}

// ---------------------------------------------------------------------------
// Signing in as a seeded account, through the sign-in page (as a member does).
async function signIn(page, email) {
  await page.goto(`${APP}/sign-in?next=%2Fapp`)
  await page.getByLabel('Email address', { exact: true }).fill(email)
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(new RegExp(`^${APP.replace(/\./g, '\\.')}/app`), { timeout: 30000 })
}
async function closeMoments(page) {
  for (const id of ['education-first-follow', 'education-first-points']) {
    const m = page.getByTestId(id)
    if (await m.isVisible().catch(() => false)) await m.getByRole('button', { name: /^Close: / }).click().catch(() => {})
  }
}
// The first of several screens that can come next (each a locator), polled up to ms; null when none showed. A poll
// rather than Promise.race of waitFor calls, so no wait is left running (and later rejecting) after the race.
async function firstVisible(choices, ms = 20000) {
  const until = Date.now() + ms
  for (;;) {
    for (const [key, locator] of Object.entries(choices)) if (await locator.first().isVisible().catch(() => false)) return key
    if (Date.now() >= until) return null
    await sleep(250)
  }
}
// SP-UX-002 v1.3 S4: whether My Interests is on as the app reads it. /app/interests is My Interests while
// ux13_my_interests is on and sends the member to Settings otherwise (myInterests.tsx, MyInterestsRoute).
async function myInterestsOn(page) {
  await page.goto(`${APP}/app/interests`)
  const shown = await firstVisible({ mine: page.getByTestId('my-interests'), settings: page.getByTestId('settings-list') })
  return shown === 'mine' && new URL(page.url()).pathname === '/app/interests'
}
// Active use of the page: small scrolls and pointer moves, as a member reading does.
async function beActive(page, seconds) {
  for (let i = 0; i < seconds * 2; i++) {
    await page.mouse.move(120 + (i % 5), 400).catch(() => {})
    await page.mouse.wheel(0, i % 2 ? 1 : -1).catch(() => {})
    await sleep(500)
  }
}
// What the register page shows once settled: the form, a link status, or closed.
async function registerState(page) {
  const form = page.getByTestId('register-form')
  const unavailable = page.getByTestId('register-unavailable')
  const closed = page.getByTestId('register-closed')
  await Promise.race([form.waitFor(), unavailable.waitFor(), closed.waitFor()]).catch(() => {})
  await sleep(500)
  if (await unavailable.isVisible()) return `unavailable:${await unavailable.getAttribute('data-status')}`
  if (await closed.isVisible()) return 'closed'
  return (await form.isVisible()) ? 'form' : 'none'
}
const visible = (loc, timeout = 10000) => loc.first().waitFor({ timeout }).then(() => true, () => false)

// ---------------------------------------------------------------------------
// Phase A: visitor rows, the unconfirmed account, and the creator's own pages (before anyone new reads its post, so
// its insights still show 4 viewers).
async function phaseA(browser, vp) {
  const ctx = await guardedContext(browser, vp)
  const page = await newPage(ctx)
  try {
    // Rows 1, 2, 3, 8: the register page of the creator's referral link.
    let state = 'none'
    if (!REGISTER_CODE) {
      for (const n of ['1', '2', '3', '8']) record(n, vp, 'skip', 'no registration code given (REGISTER_CODE)')
    } else {
      // The page settles once the link's status is answered (R1.7): wait for that answer, then for what it shows.
      const answered = page.waitForResponse((r) => r.url().endsWith('/rest/v1/rpc/app_registration_link_status'), { timeout: 20000 }).catch(() => null)
      await page.goto(`${APP}/register/${encodeURIComponent(REGISTER_CODE)}`)
      await answered
      state = await registerState(page)
      const linkState = state
      // Row 2 is the real link on staging. Rows 1, 3 and 8 need the form: while staging's registration is not open, its
      // link status is answered "ok" in this browser only (nothing on staging changes; the sign-up request is answered
      // locally too, row 3), and the page is opened again.
      let formNote = ''
      await row('2', vp, page, 'link-status', async () => {
        if (state === 'form') return ['skip', 'the link is open on staging; no full or paused link to open']
        if (state === 'none') return ['fail', 'the register page showed neither the form nor a status']
        const passwords = await page.getByLabel('Password', { exact: true }).count()
        return [passwords === 0 ? 'pass' : 'fail', `${state}: told before any password field (${passwords} password fields)`]
      })
      if (state !== 'form' && state !== 'none' && state !== 'closed') {
        await page.route('**/rest/v1/rpc/app_registration_link_status', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '"ok"' }))
        await page.goto(`${APP}/register/${encodeURIComponent(REGISTER_CODE)}`)
        state = await registerState(page)
        formNote = ` (staging's link is ${linkState}; its status answered "ok" in the browser)`
      }
      const notShown = `the registration form is not shown on staging (${state}); needs an open link`
      await row('1', vp, page, 'register-form', async () => {
        if (state !== 'form') return ['skip', notShown]
        const f = page.getByTestId('register-form')
        const show = await f.getByRole('button', { name: 'Show password' }).count()
        const confirm = await f.getByLabel(/confirm password/i).count()
        const name = await f.getByLabel('Your name', { exact: true }).count()
        const hint = /suggest a username/i.test(flat(await f.innerText()))
        const boxes = await f.getByRole('checkbox').count()
        const adult = await f.getByLabel(/at least 18 years old/).count()
        const policy = await f.getByLabel(/I have read and agree to the Terms of Service/).count()
        const email = await f.getByLabel('Email address', { exact: true }).count()
        const ok = email === 1 && show === 1 && confirm === 0 && name === 1 && hint && adult === 1 && (policy === 1 || boxes === 1)
        return [ok ? 'pass' : 'fail', `email ${email}, Show ${show}, confirm password ${confirm}, name ${name}, username suggested ${hint}, 18+ ${adult}, policies ${policy}${formNote}`]
      })
      await row('8', vp, page, 'policy-versions', async () => {
        if (state !== 'form') return ['skip', notShown]
        if (!REQUIRED) return ['skip', 'no member document versions are required on staging (ops.required_policies() is null)']
        // The page reads the required versions after it opens; until then it shows the published ones.
        const required = Object.values(REQUIRED).map(String).sort()
        let shown = []
        for (let i = 0; i < 30; i++) {
          const text = flat(await page.getByTestId('policies').innerText().catch(() => ''))
          shown = [...text.matchAll(/\(version ([^)]+)\)/g)].map((m) => m[1]).sort()
          if (JSON.stringify(shown) === JSON.stringify(required)) break
          await sleep(500)
        }
        return [JSON.stringify(shown) === JSON.stringify(required) ? 'pass' : 'fail', `shown ${shown.join(', ') || 'none'}; required ${required.join(', ')}${formNote}`]
      })
      await row('3', vp, page, 'check-your-email', async () => {
        if (state !== 'form') return ['skip', notShown]
        if (await page.locator('iframe[src*="hcaptcha"], iframe[src*="turnstile"], iframe[src*="challenges.cloudflare.com"], [data-testid="captcha"], [data-testid="auth-captcha"]').count()) {
          return ['skip', 'the security check is on: a hosted sign-up would need a person (manual)']
        }
        // The sign-up request is answered here: no account and no email are made on staging.
        await page.route('**/auth/v1/signup**', (route) => route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ id: crypto.randomUUID(), aud: 'authenticated', role: '', email: `nobody-${RUN}@staging-acceptance.invalid`,
            identities: [{ id: crypto.randomUUID(), provider: 'email', identity_data: {} }], user_metadata: {}, app_metadata: {}, created_at: new Date().toISOString() }),
        }))
        const f = page.getByTestId('register-form')
        await f.getByLabel('Email address', { exact: true }).fill(`nobody-${RUN}@staging-acceptance.invalid`)
        await f.getByLabel('Password', { exact: true }).fill(`Acceptance-${RUN}-not-used`)
        await f.getByLabel('Your name', { exact: true }).fill('Acceptance Visitor')
        await f.getByLabel(/at least 18 years old/).check()
        const policy = f.getByLabel(/I have read and agree to the Terms of Service/)
        if (await policy.count()) await policy.check()
        await f.getByRole('button', { name: 'Create account' }).click()
        const sent = page.getByTestId('register-sent')
        await sent.waitFor()
        const resend = sent.getByRole('button', { name: /Resend link/ })
        const cooling = (await resend.isDisabled()) && /\d/.test(flat(await resend.innerText()))
        const change = await sent.getByRole('button', { name: 'Use a different email' }).count()
        const signInLink = await sent.getByRole('link', { name: 'Sign in' }).count()
        return [cooling && change === 1 && signInLink === 1 ? 'pass' : 'fail', `Resend cooling down ${cooling}; Use a different email ${change}; Sign in ${signInLink}`]
      })
    }

    // Row 5: the unconfirmed account signs in.
    await row('5', vp, page, 'unconfirmed-sign-in', async () => {
      await page.goto(`${APP}/sign-in?next=%2Fapp`)
      await page.getByLabel('Email address', { exact: true }).fill(UNCONFIRMED)
      await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
      await page.getByRole('button', { name: 'Sign in' }).click()
      const box = page.getByTestId('signin-unconfirmed')
      const shown = await visible(box, 15000)
      const text = shown ? flat(await box.innerText()) : ''
      const resend = shown ? await box.getByRole('button', { name: /Resend|Send a new link/ }).count() : 0
      const wrong = /wrong password|invalid login/i.test(flat(await page.locator('main').innerText().catch(() => '')))
      return [shown && /Confirm your email/.test(text) && resend >= 1 && !wrong ? 'pass' : 'fail', `confirm message ${shown}, Resend ${resend}, wrong password shown ${wrong}`]
    })
  } finally {
    await ctx.close()
  }

  // The creator's own pages.
  const cctx = await guardedContext(browser, vp)
  const cpage = await newPage(cctx)
  try {
    await signIn(cpage, CREATOR.email)
    await row('26', vp, cpage, 'insights-audience', async () => {
      await cpage.goto(`${APP}/app/insights`)
      await cpage.getByTestId('hub-tabs').getByRole('tab', { name: 'Audience' }).click()
      let aud = ''
      for (let i = 0; i < 30; i++) {
        aud = flat(await cpage.getByTestId('hub-view-audience').innerText())
        if (/Followers who saw a post .*Fewer than 5/.test(aud)) break
        await sleep(500)
      }
      return [/Followers who saw a post .*Fewer than 5/.test(aud) ? 'pass' : 'fail', /Fewer than 5/.test(aud) ? '4 followers who saw a post read "Fewer than 5"' : 'no "Fewer than 5" for 4 viewers']
    })
    await row('22', vp, cpage, 'my-split-referrals', async () => {
      await cpage.goto(`${APP}/app/split`)
      // My Split shows Referrals in one of three approved layouts, by staging's switches: the classic page's "More about
      // My Split" row (split-more-referrals), Package A's Earn tab (my_split_tabs), or SP-005's journey fold "Invite
      // friends" (split_journey). Each holds the same referral card (referral-joined, referral-places), checked below.
      const layouts = {
        classic: cpage.getByTestId('split-more-referrals').locator('summary'),
        tabs: cpage.getByTestId('split-tab-button-earn'),
        journey: cpage.getByTestId('split-journey-referrals').locator('summary'),
      }
      const layout = await firstVisible(layouts)
      if (!layout) throw new Error('My Split showed none of its referral entries (More about My Split, the Earn tab, Invite friends)')
      await layouts[layout].click()
      const joined = flat(await cpage.getByTestId('referral-joined').innerText().catch(() => ''))
      const places = cpage.getByTestId('referral-places')
      const placesText = flat(await places.innerText().catch(() => ''))
      return [joined.includes('Acceptance Follower 1') && placesText.length > 0 ? 'pass' : 'fail',
        `${layout} layout; joined: ${joined.includes('Acceptance Follower 1') ? 'Acceptance Follower 1' : 'not shown'}; places (${await places.getAttribute('data-state').catch(() => '-')}): ${placesText.slice(0, 120)}`]
    })
    await row('19', vp, cpage, 'sample-creator', async () => {
      if (!SAMPLE_USER) return ['skip', 'no active sample creator on staging']
      await cpage.goto(`${APP}/app/u/${encodeURIComponent(SAMPLE_USER)}`)
      const identity = cpage.getByTestId('profile-identity')
      const badge = await visible(identity.getByTestId('sample-creator-badge'))
      const disclosure = cpage.getByTestId('sample-creator-disclosure')
      const link = await disclosure.getByRole('link', { name: 'About sample creators' }).count()
      // The workflow gives the creator's newest live photo or video post, else any live post, else none (data: the
      // creator has no live post; the profile, About link and Help are still checked).
      let postBadge = 'no live post by any active sample creator (data)'
      if (SAMPLE_POST) {
        await cpage.goto(`${APP}/app/post/${encodeURIComponent(SAMPLE_POST)}`)
        const post = cpage.getByTestId('post').first()
        await post.waitFor()
        postBadge = String((await post.getByTestId('sample-creator-badge').count()) === 1)
      }
      await cpage.goto(`${APP}/app/help`)
      const help = await visible(cpage.getByTestId('help-sample-creators'))
      const ok = badge && link === 1 && help && postBadge !== 'false'
      return [ok ? 'pass' : 'fail', `profile badge ${badge}, About link ${link}, post badge ${postBadge}, Help entry ${help}; the card in a feed is checked by hand`]
    })
    await row('about', vp, cpage, 'about-sample-creators', async () => {
      await cpage.goto(`${APP}/app/help`)
      await cpage.getByTestId('help-sample-creators').click()
      await cpage.waitForURL(`${APP}/app/about/sample-creators`)
      const about = flat(await cpage.getByTestId('about-sample-creators').innerText())
      const ok = /fictional accounts created and run by Splitpost/.test(about) && /no monetary value and cannot be redeemed/.test(about) && !/convert|cash out|withdraw/i.test(about)
      return [ok ? 'pass' : 'fail', ok ? 'fictional, run by Splitpost; simulated points with no monetary value' : about.slice(0, 200)]
    })
  } finally {
    await cctx.close()
  }
}

// ---------------------------------------------------------------------------
// Phase B: a fresh account per viewport, from first run on.
async function phaseB(browser, vp) {
  const me = FRESH[vp]
  const ctx = await guardedContext(browser, vp)
  const page = await newPage(ctx)
  let picked = []
  let onDiscover = false
  // Whether first run asked "What brings you to Splitpost?" (the 08 switches on) and the member answered it.
  let introAnswered = false
  try {
    await row('9', vp, page, 'first-run', async () => {
      const steps = []
      try {
        return await firstRun(steps)
      } catch (e) {
        // Which screen did not come: the steps reached so far go with the error.
        throw new Error(`${String(e && e.message ? e.message : e).split('\n')[0]} (reached: sign-in${steps.length ? `, ${steps.join(', ')}` : ''})`)
      }
    })
    async function firstRun(steps) {
      await signIn(page, me.email)
      // Onboarding correction: the four welcome screens, once, before the name.
      const region = page.locator('[data-testid="welcome-screens"][data-first-run="true"]')
      await region.waitFor({ timeout: 20000 })
      for (let i = 0; i < 3; i++) await region.getByRole('button', { name: 'Next' }).click()
      await region.getByRole('button', { name: "Let's get started" }).click()
      steps.push('welcome')
      await page.getByText(/Step 1: Your name/).waitFor({ timeout: 20000 })
      steps.push('name')
      const welcome = await page.getByTestId('welcome-screens').count()
      const prefilled = (await page.getByLabel('Display name').inputValue()) === me.name && (await page.getByLabel('Username').inputValue()).length > 0
      await page.getByLabel('Username').fill(`acceptance_${vp}_${RUN}`)
      await page.getByRole('button', { name: 'Continue' }).click()
      // With the 08 switches on, what brings you comes next.
      const intention = page.getByTestId('first-run-intention')
      // The interests step's heading: "What are you into?", or under design_v2 (Porcelain, on on staging) "What do you
      // want to see more of?" (profileDetails.tsx, InterestsSetup). Same step, same chips and two Skip for now.
      const interestsHeading = page.getByTestId('first-run-interests').getByRole('heading', { level: 1, name: /^(What are you into\?|What do you want to see more of\?)$/ })
      if (!(await firstVisible({ intention, interests: interestsHeading }))) throw new Error('neither what brings you nor the interests step came after the name')
      if (await intention.isVisible().catch(() => false)) {
        await intention.getByRole('button', { name: 'Learn and explore', exact: true }).click()
        await intention.getByRole('button', { name: 'Continue', exact: true }).click()
        steps.push('what brings you')
        introAnswered = true
      }
      await interestsHeading.waitFor()
      steps.push('interests')
      const skips = await page.getByRole('button', { name: 'Skip for now' }).count()
      const chips = page.getByTestId('first-run-interests').locator('button[aria-pressed="false"]')
      await chips.first().waitFor()
      for (let i = 0; i < 2; i++) {
        const c = chips.first()
        picked.push(flat(await c.innerText()))
        await c.click()
      }
      await page.getByRole('button', { name: 'Skip for now' }).first().click()
      const matters = page.getByTestId('first-run-aspirations')
      // Founder directive B3: first run ends with the optional profile picture step, always last, right before
      // Discover (firstRun.tsx, PhotoStep). The member here leaves it for later ("I'll do this later").
      const photo = page.getByTestId('first-run-photo')
      const discover = page.getByRole('heading', { name: 'Discover', level: 1 })
      let next = await firstVisible({ matters, photo, discover })
      if (next === 'matters') {
        await matters.getByRole('button', { name: 'Skip for now' }).click()
        steps.push('what matters')
        next = await firstVisible({ photo, discover })
      }
      if (next === 'photo') {
        await photo.getByTestId('photo-later').click()
        steps.push('photo (later)')
      }
      await discover.waitFor()
      steps.push('discover')
      onDiscover = true
      const tour = (await page.getByTestId('app-tour').count()) + welcome
      return [prefilled && skips === 2 && tour === 0 && page.url() === `${APP}/app/discover` ? 'pass' : 'fail',
        `sign-in, ${steps.join(', ')}; name prefilled and username suggested ${prefilled}; Skip for now x${skips}; welcome left over or tour ${tour}. The confirmation link step is by hand (row 4)`]
    }
    if (!onDiscover) {
      for (const n of ['10', '12', '13', '20', '21']) record(n, vp, 'skip', 'first run did not reach Discover (row 9)')
      return
    }
    await row('10', vp, page, 'interests-kept', async () => {
      // SP-UX-002 v1.3 S4: while ux13_my_interests is on (on on staging), My Interests (/app/interests, Settings › My
      // Interests) is the one place interests are kept and changed; Settings › Discover is "Your Discover choices"
      // and holds neither the old interests list nor Make Splitpost yours. The picks from first run must be there.
      if (await myInterestsOn(page)) {
        const selected = page.getByTestId('interests-selected')
        const kept = []
        for (const p of picked) {
          if (await visible(selected.getByRole('button', { name: `Remove ${p}`, exact: true }), 15000)) kept.push(p)
        }
        const shown = flat(await selected.innerText().catch(() => ''))
        return [picked.length === 2 && kept.length === 2 ? 'pass' : 'fail',
          `picked ${picked.join(' and ')}; My Interests (Settings › My Interests) shows them selected: ${kept.length}/2 (selected: ${shown.slice(0, 160) || 'none'})`]
      }
      await page.goto(`${APP}/app/settings/discover`)
      const listed = page.getByTestId('discover-settings-interests')
      const yours = page.getByTestId('yours-about')
      await Promise.race([listed.waitFor(), yours.waitFor()]).catch(() => {})
      if (await listed.isVisible()) {
        const list = flat(await listed.innerText())
        return [picked.length === 2 && picked.every((p) => list.includes(p)) ? 'pass' : 'fail', `picked ${picked.join(' and ')}; Settings shows them: ${picked.every((p) => list.includes(p))}`]
      }
      // With the preference switches on, Settings is Make Splitpost yours, whose About you points to the profile.
      await yours.getByTestId('discover-settings-edit-interests').click()
      await page.waitForURL(/\/app\/profile/)
      const kept = []
      for (const p of picked) {
        const chip = page.locator('button[aria-pressed="true"]', { hasText: p })
        if (await visible(chip, 15000)) kept.push(p)
      }
      return [picked.length === 2 && kept.length === 2 ? 'pass' : 'fail', `picked ${picked.join(' and ')}; Settings (Make Splitpost yours) leads to Edit profile, which shows them chosen: ${kept.length}/2`]
    })
    await row('13', vp, page, 'tune-for-you', async () => {
      // SP-UX-002 v1.3 S4: while ux13_my_interests is on, My Interests takes the place of Tune For you
      // (progressive.tsx, TuneDiscoverPrompt; the v1.3 Discover has no such nudge). Tuning is never nagged for: Discover
      // shows no Tune For you on any visit, and the member reaches My Interests from Settings.
      if (await myInterestsOn(page)) {
        const seen = []
        let nudged = false
        for (let i = 0; i < 4; i++) {
          await page.goto(`${APP}/app/discover`)
          await page.getByRole('heading', { name: 'Discover', level: 1 }).waitFor()
          const tune = await visible(page.getByTestId('tune-discover'), 3000)
          nudged = nudged || tune
          seen.push(`visit ${i + 1}: ${tune ? 'Tune For you' : 'none'}`)
        }
        await page.goto(`${APP}/app/settings`)
        await page.getByTestId('settings-list').getByRole('link', { name: 'My Interests', exact: true }).click()
        await page.waitForURL(`${APP}/app/interests`)
        const reached = await visible(page.getByTestId('my-interests'), 15000)
        return [!nudged && reached ? 'pass' : 'fail',
          `My Interests on: ${seen.join('; ')}; Settings › My Interests opens My Interests ${reached}`]
      }
      // Discover visits are counted on this device; first run's landing on Discover was the first.
      const seen = []
      let shownAt = null
      for (let i = 0; i < 4 && shownAt === null; i++) {
        await page.goto(`${APP}/app/discover`)
        await page.getByRole('heading', { name: 'Discover', level: 1 }).waitFor()
        const tune = await visible(page.getByTestId('tune-discover'), 6000)
        const n = Number(await page.evaluate(() => {
          const k = Object.keys(localStorage).find((x) => x.startsWith('splitpost.tip.discover-visits.'))
          return k ? localStorage.getItem(k) : '0'
        }))
        seen.push(`visit ${n}: ${tune ? 'Tune For you' : 'none'}`)
        if (tune) shownAt = n
      }
      if (shownAt === null) return ['fail', `${seen.join('; ')}`]
      await page.getByTestId('tune-discover').getByRole('button', { name: 'Not now' }).click()
      await page.reload()
      await page.getByRole('heading', { name: 'Discover', level: 1 }).waitFor()
      const again = await visible(page.getByTestId('tune-discover'), 5000)
      return [shownAt >= 3 && !again ? 'pass' : 'fail', `${seen.join('; ')}; after Not now and a reload: ${again ? 'shown again' : 'not shown'}`]
    })
    await row('12', vp, page, 'create-prompts', async () => {
      // Create asks "What brings you to Splitpost?" only of a member who hasn't answered it (progressive.tsx,
      // CreatePrompts). With the 08 switches on, first run asks it (row 9), so Create must not ask it again; the
      // question Create then asks is what you share (sharing-prompt), and Not now must put that off across a reload,
      // as it does the intent question when first run did not ask it.
      await page.goto(`${APP}/app/new`)
      // design_v3: while a post needs a photo or video, Create starts with that alone (no caption box yet).
      const box = page.getByLabel('Write a post')
      await page.getByTestId('post-composer').waitFor()
      const writes = (await box.count()) > 0
      const intent = await visible(page.getByTestId('intent-prompt'), 8000)
      const sharingFirst = await visible(page.getByTestId('sharing-prompt'), introAnswered ? 8000 : 1000)
      if (writes) await box.fill(`Acceptance draft ${RUN}`)
      // SP-PRODUCT-007 (visual first): text alone waits for a photo or video; the only thing holding Publish is that
      // hint, never a question.
      // v8 (design_v3, bucket profile-create): the same submit says Post at the top right (composer-publish).
      const publishButton = (await page.locator('[data-testid="post-composer"][data-design="v8"]').count())
        ? page.getByTestId('composer-publish').first()
        : page.getByRole('button', { name: 'Publish', exact: true })
      const publish = (await publishButton.isEnabled())
        || (await page.getByTestId('composer-needs-media').count()) === 1
      if (writes) await box.fill('')
      // The question this member should be asked, and put off with Not now.
      const askedId = introAnswered ? 'sharing-prompt' : 'intent-prompt'
      const asked = introAnswered ? sharingFirst : intent
      if (asked) await page.getByTestId(askedId).getByRole('button', { name: 'Not now' }).last().click()
      await page.reload()
      await page.getByTestId('post-composer').waitFor()
      const intentAgain = await visible(page.getByTestId('intent-prompt'), 4000)
      const askedAgain = askedId === 'intent-prompt' ? intentAgain : await visible(page.getByTestId(askedId), 4000)
      const sharing = await page.getByTestId('sharing-prompt').count()
      if (introAnswered) {
        return [!intent && !intentAgain && asked && publish && !askedAgain ? 'pass' : 'fail',
          `first run answered what brings you: intent question on Create ${intent ? 'asked again' : 'not asked again'}; what you share asked ${asked}, posting not blocked ${publish}; after Not now and a reload what you share ${askedAgain ? 'shown again' : 'not shown'}, intent ${intentAgain ? 'shown' : 'not shown'}`]
      }
      return [intent && publish && !intentAgain ? 'pass' : 'fail', `intent question ${intent}, posting not blocked ${publish}; after Not now and a reload intent ${intentAgain ? 'shown again' : 'not shown'}, sharing question ${sharing ? 'shown' : 'not shown'}`]
    })
    let followed = false
    await row('20', vp, page, 'first-follow', async () => {
      await page.goto(`${APP}/app/u/${CREATOR.username}`)
      await page.getByTestId('profile-identity').getByRole('heading', { name: CREATOR.name }).waitFor()
      await page.getByTestId('profile-actions').getByRole('button', { name: /^Follow/ }).first().click()
      followed = true
      const moment = page.getByTestId('education-first-follow')
      const shown = await visible(moment, 10000)
      const dialogs = await page.getByRole('dialog').count()
      if (shown) {
        // Desktop: Got it; mobile: the Close button.
        if (vp === 'desktop') await moment.getByRole('button', { name: 'Got it' }).click()
        else await moment.getByRole('button', { name: /^Close: / }).click()
        await moment.waitFor({ state: 'detached' })
      }
      await page.reload()
      await page.getByTestId('profile-identity').waitFor()
      const again = await visible(moment, 4000)
      return [shown && dialogs === 0 && !again ? 'pass' : 'fail', `shown ${shown} (non-modal ${dialogs === 0}), closed with ${vp === 'desktop' ? 'Got it' : 'Close'}; after a reload ${again ? 'shown again' : 'not shown'}`]
    })
    await row('21', vp, page, 'first-points', async () => {
      if (!followed) return ['skip', 'the follow (row 20) did not happen']
      await closeMoments(page)
      // Join the creator's Clique, then the creator publishes a new post (an eligible new Clique post).
      await page.getByTestId('profile-actions').getByRole('button', { name: /^(Join Clique|Add to Clique)/ }).first().click()
      await sleep(1500)
      const text = `Acceptance new Clique post ${vp} ${RUN}`
      const cctx = await guardedContext(browser, vp)
      let postUrl = ''
      try {
        const cpage = await newPage(cctx)
        await signIn(cpage, CREATOR.email)
        await cpage.goto(`${APP}/app/new`)
        await cpage.getByTestId('post-composer').waitFor()
        // design_v3: the caption comes with the photo; before it, it is written first.
        const first = (await cpage.getByLabel('Write a post').count()) > 0
        if (first) await cpage.getByLabel('Write a post').fill(text)
        // SP-PRODUCT-007 (visual first): the new post needs a photo; where the creator is offered none, the row says so.
        const input = cpage.getByTestId('media-input').first()
        if (!(await input.count()) || !/image\//.test((await input.getAttribute('accept')) ?? '')) return ['skip', 'visual first: the creator is offered no photo on this environment, so no new post can be published']
        await attachPhoto(cpage, 'clique-post.jpg')
        if (!first) await cpage.getByLabel('Caption', { exact: true }).fill(text)
        // v8: the review layer's Post (composer-publish); before it, Publish.
        const v8Post = (await cpage.locator('[data-testid="review-layer"][data-design="v8"]').count()) > 0
        await (v8Post ? cpage.getByTestId('review-layer').getByTestId('composer-publish') : cpage.getByRole('button', { name: 'Publish', exact: true })).click()
        await cpage.waitForURL(`${APP}/app`)
        await cpage.getByRole('button', { name: 'View post' }).click()
        await cpage.waitForURL(/\/app\/post\//)
        postUrl = cpage.url()
      } finally {
        await cctx.close()
      }
      await page.goto(postUrl)
      await page.getByTestId('post').filter({ hasText: text }).first().waitFor()
      const moment = page.getByTestId('education-first-points')
      let shown = false
      for (let i = 0; i < 4 && !shown; i++) {
        await beActive(page, 5)
        shown = await moment.isVisible().catch(() => false)
      }
      shown = shown || (await visible(moment, 8000))
      const words = shown ? flat(await moment.innerText()) : ''
      const honest = /simulated, have no monetary value and cannot be redeemed/.test(words)
      if (shown) {
        await page.keyboard.press('Escape')
        await moment.waitFor({ state: 'detached' })
      }
      await page.reload()
      await page.getByTestId('post').first().waitFor()
      const again = await visible(moment, 4000)
      return [shown && honest && !again ? 'pass' : 'fail',
        `after reading the creator's new Clique post: panel ${shown}, simulated and not redeemable ${honest}, closed with Escape; after a reload ${again ? 'shown again' : 'not shown'}. Welcome back on a later day: by hand`]
    })
  } finally {
    await ctx.close()
  }
}

// ---------------------------------------------------------------------------
;(async () => {
  let browser
  try {
    const [b, detail] = await bypassWorks()
    record('bypass', 'both', b, detail)
    if (b !== 'pass') throw new Error('the protection bypass does not work as expected; nothing else was run')
    browser = await chromium.launch()
    for (const vp of ['desktop', 'mobile']) await phaseA(browser, vp)
    for (const vp of ['desktop', 'mobile']) await phaseB(browser, vp)
  } catch (e) {
    record('run', 'both', 'fail', String(e && e.message ? e.message : e).split('\n')[0])
  } finally {
    if (browser) await browser.close().catch(() => {})
  }
  for (const n of ['4', '6', '7', '11']) {
    record(n, 'both', 'skip', {
      4: 'founder, by hand: needs an old or used confirmation link from a real email',
      6: 'founder, by hand: needs the sign-in email sent to an existing address',
      7: 'founder, by hand: needs a confirmed account that never finished joining, through its email',
      11: 'founder, by hand: needs a registration from a shared post link and its confirmation email',
    }[n])
  }
  if (offHost.length) record('host', 'both', 'fail', [...new Set(offHost)].join('; '))
  else record('host', 'both', 'pass', `every page stayed on ${STAGING_HOST}; the bypass header went to it only`)

  const order = (r) => (/^\d+$/.test(r) ? Number(r) : r === 'about' ? 19.5 : r === 'bypass' ? -1 : 99)
  results.sort((a, b) => order(a.row) - order(b.row) || a.viewport.localeCompare(b.viewport))
  const failed = results.filter((r) => r.outcome === 'fail').length
  const md = ['| Row | Viewport | Result | Detail |', '|---|---|---|---|',
    ...results.map((r) => `| ${r.row} | ${r.viewport} | ${r.outcome.toUpperCase()} | ${r.detail.replace(/\|/g, '\\|')} |`)].join('\n')
  fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify(results, null, 2))
  fs.writeFileSync(path.join(OUT, 'results.md'), `${md}\n`)
  console.log(`\n${md}\n`)
  console.log(failed ? `SP-ACT-001 HOSTED ACCEPTANCE: FAIL (${failed} failed)` : 'SP-ACT-001 HOSTED ACCEPTANCE: PASS')
  process.exit(failed ? 1 : 0)
})()
