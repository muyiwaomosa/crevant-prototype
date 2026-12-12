'use strict'
/**
 * SP-PRODUCT-003 v3.1 Package A hosted acceptance (docs/sp-product-003/PACKAGE-A.md): My Split as Overview, How to
 * Earn and History; membership interest on a creator's profile; muting a member's reposts on Home. At mobile (390x844)
 * and desktop (1440x900), against the hosted staging app only, with a screenshot of every step for the founder's
 * acceptance checklist. Run by the workflow "Staging acceptance" (suite pkga) after
 * scripts/db/staging-acceptance-ux13-accounts.sql -v purpose=pkga has checked that Package A is applied and its switches
 * are on and seeded the run's accounts and content, which scripts/db/staging-acceptance-accounts.sql removes afterwards:
 *
 *   STAGING_VERCEL_BYPASS_SECRET=... STAGING_ACCEPTANCE_PASSWORD=... node e2e/hosted/sp-product-003-pkga.hosted.cjs
 *   node e2e/hosted/sp-product-003-pkga.hosted.cjs --list      (the plan: checks and screenshot names; no secret, no network)
 *
 * Not covered by this run: the founder's Control Center membership interest panel (founder only; no test account is a
 * founder). Reported as a SKIP row, not a failure, for the founder's own checklist.
 *
 * Optional: RESULTS_DIR (default e2e-hosted-results: steps/ one screenshot per step, results.json and results.md,
 * nothing else), PKGA_TIMEOUT_MS (default 20000, each wait).
 *
 * First, before any check, it reads what the app itself reads: my_split_tabs, membership_interest and repost_mutes on
 * (the app's own app_features answer). If not, it fails at once, saying what is off, and runs nothing else.
 *
 * The Vercel protection bypass secret is project-wide, so it goes to the approved staging host only, exactly as in
 * e2e/hosted/sp-ux-002-v13.hosted.cjs:
 *   - the app's address is the constant STAGING_HOST below (https); STAGING_URL, if set, must name exactly it;
 *   - the header is added per request by context.route, and only when the request's host is exactly STAGING_HOST; the
 *     request is fetched without following redirects (maxRedirects 0), so the header never follows a redirect, and the
 *     answer must come from STAGING_HOST; the Supabase API, fonts and every other host get the request untouched;
 *   - no context-wide headers, no bypass cookie, no service workers (every request passes the route);
 *   - a main-frame navigation to any other host fails the run;
 *   - nothing is recorded but screenshots: no HAR file and no video, and no request headers, bodies or console output
 *     are printed or saved (the app's own switch and earning rule answers are read, never kept).
 *
 * Changes on staging: only as the run's own accounts, all removed with them (a membership interest recorded and
 * withdrawn, a repost mute set and lifted). The funnel recording call is answered locally, so no funnel row is written.
 * No money value is shown or checked anywhere but the membership interest amounts, which are interest only.
 *
 * Results: one row per check and viewport, pass, fail or skip (with the reason). Exit 1 if any row fails.
 */
const fs = require('node:fs')
const path = require('node:path')

const STAGING_HOST = 'splitpost-app-git-staging-crevant.vercel.app'
const APP = `https://${STAGING_HOST}`
const BYPASS_HEADER = 'x-vercel-protection-bypass'

const VIEWPORTS = {
  mobile: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true },
  desktop: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 },
}
const CHECKS = {
  A1: 'My Split: three tabs, Overview, How to Earn and History, each opening its own panel; arrow keys move between them',
  A2: 'How to Earn: the rules in force, each value the engine\'s own (a qualified referral as the app reads it), what does not earn, "no cash value", and no money figure',
  A3: 'Membership interest: Support on a creator\'s profile offers $5, $10, $15, $25, another amount or not sure, says nothing is charged, records only after Confirm, and can be withdrawn',
  A4: 'Repost muting: Mute reposts on a member\'s profile removes their reposts from Home and keeps their own posts; Unmute brings the repost back',
}
// Screenshots, by check, in steps/ as <viewport>-<name>.png.
const STEPS = {
  A1: ['split-overview', 'split-earn', 'split-history'],
  A2: ['split-earn-rules'],
  A3: ['membership-options', 'membership-confirm', 'membership-recorded', 'membership-withdrawn'],
  A4: ['home-before-mute', 'profile-muted', 'home-after-mute', 'home-after-unmute'],
}
const PKGA_SWITCHES = ['my_split_tabs', 'membership_interest', 'repost_mutes']

if (process.argv.includes('--list')) {
  console.log(JSON.stringify({ viewports: VIEWPORTS, checks: CHECKS, steps: STEPS }, null, 2))
  process.exit(0)
}
const { chromium } = require('playwright')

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
const TIMEOUT = Math.max(2000, Number(process.env.PKGA_TIMEOUT_MS) || 20000)
const OUT = path.resolve(process.env.RESULTS_DIR || 'e2e-hosted-results')
const STEP_DIR = path.join(OUT, 'steps')
fs.mkdirSync(STEP_DIR, { recursive: true })

const ACCOUNT = (vp) => `acceptance-ux13-established-${vp}@staging-acceptance.invalid`
const CREATOR = { name: 'Acceptance Grace', username: 'acceptance_ux13_grace' }
const REPOSTER = { name: 'Acceptance Maya', username: 'acceptance_ux13_maya' }
const flat = (s) => String(s ?? '').replace(/\s+/g, ' ').trim()
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

// ---------------------------------------------------------------------------
const results = []
const offHost = []
const captured = new Set()
function record(row, viewport, outcome, detail) {
  results.push({ row: String(row), viewport, outcome, detail: flat(detail).slice(0, 400) })
  console.log(`${outcome.toUpperCase().padEnd(6)}  ${row} (${viewport})${detail ? `: ${flat(detail).slice(0, 400)}` : ''}`)
}
async function step(page, vp, name) {
  const file = `${vp}-${name}.png`
  await sleep(400)
  await page.screenshot({ path: path.join(STEP_DIR, file), fullPage: false }).then(() => captured.add(file), () => {})
}
async function check(n, vp, page, fn) {
  const notes = []
  try {
    const ok = await fn(notes)
    record(n, vp, ok ? 'pass' : 'fail', notes.join('; '))
  } catch (e) {
    if (page) await page.screenshot({ path: path.join(STEP_DIR, `${vp}-${n.toLowerCase()}-error.png`), fullPage: false }).catch(() => {})
    record(n, vp, 'fail', [...notes, String(e && e.message ? e.message : e).split('\n')[0]].join('; '))
  }
}

// ---------------------------------------------------------------------------
// The bypass, to the approved host only.
async function guardedContext(browser, viewport) {
  const ctx = await browser.newContext({ ...VIEWPORTS[viewport], serviceWorkers: 'block', locale: 'en-CA' })
  await ctx.route('**/*', async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    // The funnel recording call is answered here, so the acceptance writes no funnel row.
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
  page.setDefaultTimeout(TIMEOUT)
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
const appUrl = (p) => `${APP}${p}`
async function signIn(page, email) {
  await page.goto(appUrl('/sign-in?next=%2Fapp'))
  await page.getByLabel('Email address', { exact: true }).fill(email)
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(new RegExp(`^${APP.replace(/\./g, '\\.')}/app`), { timeout: TIMEOUT * 1.5 })
}
async function closeMoments(page) {
  for (const id of ['education-first-follow', 'education-first-points']) {
    const m = page.getByTestId(id)
    if (await m.isVisible().catch(() => false)) await m.getByRole('button', { name: /^Close: / }).click().catch(() => {})
  }
}
async function homeLoaded(page) {
  const loaded = page.locator('[data-testid="home-feed"][data-loaded="true"]')
  const note = page.locator('main [data-testid="error-note"]')
  await loaded.or(note).first().waitFor()
  if (await loaded.count()) return
  const code = await note.first().getAttribute('data-error-code').catch(() => null)
  throw new Error(`Home showed "Something went wrong" (error code ${code || 'not given'})`)
}
async function openHome(page) {
  await page.goto(appUrl('/app'))
  await homeLoaded(page)
  await sleep(800)
  await closeMoments(page)
  await page.evaluate(() => window.scrollTo(0, 0))
}
// Home as shown: each post's author and, for a repost, who reposted it.
async function homeRows(page) {
  return page.locator('[data-testid="home-feed"]').evaluate((feed) =>
    [...feed.querySelectorAll('article[data-testid="post"]')].map((a) => ({
      author: (a.getAttribute('aria-label') || '').replace(/^Post by /, ''),
      repostBy: (a.querySelector('[data-testid="reposted-by"] a')?.textContent || '').trim() || null,
    })))
}
// Scrolls to a Home post (the repost or the member's own post) for the screenshot, if it is there.
async function showOnHome(page, name, repost) {
  const sel = repost ? `article[data-testid="post"]:has([data-testid="reposted-by"] a:text-is("${name}"))` : `article[data-testid="post"][aria-label="Post by ${name}"]`
  const a = page.locator(`[data-testid="home-feed"] ${sel}`).first()
  if (await a.count()) await a.scrollIntoViewIfNeeded().catch(() => {})
}
async function openProfileMenu(page, who) {
  await page.goto(appUrl(`/app/u/${who.username}`))
  await page.getByRole('button', { name: `More options for ${who.name}` }).click()
  await page.getByTestId('profile-more').waitFor()
}

// ---------------------------------------------------------------------------
// Ready: what the app itself reads, once signed in. The three Package A switches on, and the earning rules in force.
async function ready(page) {
  await page.goto('about:blank')
  const body = (r) => Promise.race([r.json(), sleep(TIMEOUT).then(() => null)])
  const features = page.waitForResponse((r) => r.url().endsWith('/rest/v1/rpc/app_features') && r.request().method() === 'POST', { timeout: TIMEOUT * 1.5 })
    .then(body).catch(() => null)
  await page.goto(appUrl('/app/split'))
  const f = await features
  const off = f ? PKGA_SWITCHES.filter((k) => f[k] !== true) : PKGA_SWITCHES
  const problems = []
  if (!f) problems.push('the app did not read its switches (app_features)')
  else if (off.length) problems.push(`switches off: ${off.join(', ')}`)
  return problems
}

async function member(browser, vp) {
  const ctx = await guardedContext(browser, vp)
  const page = await newPage(ctx)
  try {
    await signIn(page, ACCOUNT(vp))
    const problems = await ready(page)
    record('ready', vp, problems.length ? 'fail' : 'pass', problems.length ? problems.join('; ') : `${PKGA_SWITCHES.join(', ')} on, as the app reads them`)
    if (problems.length) return false

    // A1, A2: My Split. The earning rules are read as the app reads them, for the value the display must show.
    let rules = null
    await check('A1', vp, page, async (notes) => {
      const rulesRead = page.waitForResponse((r) => r.url().endsWith('/rest/v1/rpc/app_earning_rules'), { timeout: TIMEOUT * 1.5 })
        .then((r) => Promise.race([r.json(), sleep(TIMEOUT).then(() => null)])).catch(() => null)
      await page.goto(appUrl('/app/split'))
      await page.getByTestId('split-tabs').waitFor()
      await closeMoments(page)
      const tabs = await page.getByRole('tablist', { name: 'My Split' }).getByRole('tab').allInnerTexts()
      const labels = tabs.map(flat)
      notes.push(`tabs: ${labels.join(', ')}`)
      const sel = async () => (await page.getByTestId('split-tabs').getAttribute('data-tab'))
      const opened = []
      for (const [key, shot] of [['overview', 'split-overview'], ['earn', 'split-earn'], ['history', 'split-history']]) {
        await page.getByTestId(`split-tab-button-${key}`).click()
        const panel = page.locator(`#split-panel-${key}`)
        await panel.waitFor()
        if (key === 'earn') rules = await rulesRead
        const shown = (await sel()) === key && (await page.getByTestId(`split-tab-button-${key}`).getAttribute('aria-selected')) === 'true' &&
          (await panel.isVisible()) && flat(await panel.innerText()).length > 0
        opened.push(`${key} ${shown}`)
        await step(page, vp, shot)
      }
      // Arrow keys: from History, ArrowLeft goes to How to Earn.
      await page.getByTestId('split-tab-button-history').focus()
      await page.keyboard.press('ArrowLeft')
      const keys = (await sel()) === 'earn'
      notes.push(`each opens its panel: ${opened.join(', ')}; ArrowLeft from History opens How to Earn ${keys}`)
      return labels.join('|') === 'Overview|How to Earn|History' && opened.every((o) => o.endsWith('true')) && keys
    })

    await check('A2', vp, page, async (notes) => {
      await page.getByTestId('split-tab-button-earn').click()
      const earn = page.getByTestId('split-earn')
      await earn.waitFor()
      const text = flat(await earn.innerText())
      const rows = await earn.getByTestId('split-earn-rule').evaluateAll((els) => els.map((e) => ({
        key: e.getAttribute('data-rule'),
        value: (e.querySelector('[data-testid="split-earn-value"] b')?.textContent || '').trim() || null,
      })))
      const referral = rows.find((r) => r.key === 'referrals')
      const inForce = rules && rules.referral ? Number(rules.referral.points) : null
      const referralOk = !!referral && inForce !== null && Number(String(referral.value).replace(/[^0-9]/g, '')) === inForce
      const notEarn = /don.t earn points/i.test(flat(await earn.getByTestId('split-earn-not').innerText()))
      const noCash = /Connection Points have no cash value/.test(flat(await earn.getByTestId('split-earn-versions').innerText()))
      // No money value: the How to Earn panel names no dollar or cents amount and no per-1,000 rate.
      const money = text.match(/(?:CA)?\$\s?\d|\d+\s?(?:¢|cents?\b)|per 1,?000/gi)
      const paused = await earn.getByTestId('split-earn-paused').count()
      await earn.scrollIntoViewIfNeeded()
      await step(page, vp, 'split-earn-rules')
      notes.push(`${rows.length} rules (${rows.map((r) => `${r.key}${r.value ? ` ${r.value}` : ''}`).join(', ')}); a qualified referral shows ${referral ? referral.value : 'nothing'}, in force ${inForce ?? 'not read'}; what does not earn ${notEarn}; "no cash value" ${noCash}; money figures ${money ? money.join(', ') : 'none'}${paused ? '; earning is paused (shown)' : ''}`)
      return rows.length > 0 && referralOk && notEarn && noCash && !money
    })

    // A3: membership interest on the Clique creator's profile, recorded then withdrawn.
    await check('A3', vp, page, async (notes) => {
      await openProfileMenu(page, CREATOR)
      await page.getByTestId('profile-more').getByTestId('support-button').click()
      const sheet = page.getByTestId('membership-interest-sheet')
      await sheet.waitFor()
      const options = []
      for (const v of ['usd_5', 'usd_10', 'usd_15', 'usd_25', 'custom', 'not_sure']) options.push(`${v} ${await sheet.getByTestId(`membership-option-${v}`).isVisible()}`)
      const disclosure = /Nothing is charged/i.test(flat(await sheet.getByTestId('membership-disclosure').innerText()))
      await sheet.getByTestId('membership-option-usd_15').click()
      await step(page, vp, 'membership-options')
      await sheet.getByTestId('membership-continue').click()
      const confirm = flat(await sheet.getByTestId('membership-confirm').innerText())
      // Nothing is recorded before Confirm: no success message yet.
      const notYet = !(await sheet.getByText(/^Recorded: /).count())
      await step(page, vp, 'membership-confirm')
      await sheet.getByTestId('membership-confirm-button').click()
      const recorded = await sheet.getByText(/Recorded: interested in \$15 a month/).first().waitFor().then(() => true, () => false)
      await step(page, vp, 'membership-recorded')
      // Closed and opened again: the recorded choice holds, and it can be withdrawn.
      await sheet.getByRole('button', { name: 'Done' }).click()
      await sheet.waitFor({ state: 'detached' }).catch(() => {})
      await openProfileMenu(page, CREATOR)
      const remembered = /you said \$15 a month/.test(flat(await page.getByTestId('profile-more').getByTestId('support-button').innerText()))
      await page.getByTestId('profile-more').getByTestId('support-button').click()
      await sheet.waitFor()
      await sheet.getByRole('button', { name: 'Withdraw my interest' }).click()
      const withdrawn = await sheet.getByText('Your membership interest was withdrawn.').first().waitFor().then(() => true, () => false)
      await step(page, vp, 'membership-withdrawn')
      await sheet.getByRole('button', { name: 'Done' }).click().catch(() => {})
      notes.push(`options: ${options.join(', ')}; "nothing is charged" ${disclosure}; confirm step "${confirm.slice(0, 90)}"; nothing recorded before Confirm ${notYet}; recorded ${recorded}; kept after reopening ${remembered}; withdrawn ${withdrawn}`)
      return options.every((o) => o.endsWith('true')) && disclosure && /\$15 a month/.test(confirm) && notYet && recorded && remembered && withdrawn
    })

    // A4: Maya's repost of a Home cooking post leaves Home when her reposts are muted, and comes back when unmuted.
    await check('A4', vp, page, async (notes) => {
      const reposts = (rows) => rows.filter((r) => r.repostBy === REPOSTER.name).length
      const own = (rows) => rows.filter((r) => r.author === REPOSTER.name && !r.repostBy).length
      await openHome(page)
      const before = await homeRows(page)
      await showOnHome(page, REPOSTER.name, true)
      await step(page, vp, 'home-before-mute')
      await openProfileMenu(page, REPOSTER)
      const button = page.getByTestId('profile-more').getByTestId('repost-mute-button')
      if (/Unmute reposts/.test(flat(await button.innerText()))) {
        notes.push('Maya was already muted at the start')
        return false
      }
      await button.click()
      const note = page.getByTestId('profile-more').getByTestId('repost-mute-note')
      const said = await note.getByText(/won't see .* reposts on Home\. Their own posts still show\./).waitFor().then(() => true, () => false)
      await step(page, vp, 'profile-muted')
      await openHome(page)
      const after = await homeRows(page)
      await showOnHome(page, REPOSTER.name, false)
      await step(page, vp, 'home-after-mute')
      await openProfileMenu(page, REPOSTER)
      const unmuteButton = page.getByTestId('profile-more').getByTestId('repost-mute-button')
      const showsUnmute = /Unmute reposts/.test(flat(await unmuteButton.innerText()))
      await unmuteButton.click()
      const back = await page.getByTestId('profile-more').getByTestId('repost-mute-note').getByText(/reposts can show on your Home again\./).waitFor().then(() => true, () => false)
      await openHome(page)
      const restored = await homeRows(page)
      await showOnHome(page, REPOSTER.name, true)
      await step(page, vp, 'home-after-unmute')
      notes.push(`Maya's reposts on Home: before ${reposts(before)}, muted ${reposts(after)}, unmuted ${reposts(restored)}; her own posts: before ${own(before)}, muted ${own(after)}; the note said so ${said}; Unmute shown while muted ${showsUnmute}; unmute note ${back}`)
      return reposts(before) > 0 && reposts(after) === 0 && own(after) === own(before) && own(before) > 0 && reposts(restored) > 0 && said && showsUnmute && back
    })
    return true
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
    for (const vp of ['mobile', 'desktop']) {
      if (!(await member(browser, vp))) throw new Error('the staging app is not ready for the Package A acceptance (see the ready row); nothing else was run')
    }
  } catch (e) {
    record('run', 'both', 'fail', String(e && e.message ? e.message : e).split('\n')[0])
  } finally {
    if (browser) await browser.close().catch(() => {})
  }
  record('founder-panel', 'both', 'skip', 'not covered by this run: the Control Center membership interest panel is founder only, and no test account is a founder; it is on the founder\'s own checklist')
  const all = ['mobile', 'desktop'].flatMap((vp) => Object.values(STEPS).flat().map((s) => `${vp}-${s}.png`))
  const missing = all.filter((n) => !captured.has(n))
  record('screens', 'both', missing.length ? 'fail' : 'pass', missing.length ? `not captured: ${missing.join(', ')}` : `all ${all.length} step screenshots captured in steps/`)
  if (offHost.length) record('host', 'both', 'fail', [...new Set(offHost)].join('; '))
  else record('host', 'both', 'pass', `every page stayed on ${STAGING_HOST}; the bypass header went to it only`)

  const order = (r) => (r === 'bypass' ? -2 : r === 'ready' ? -1 : /^A\d+$/.test(r) ? Number(r.slice(1)) : 99)
  results.sort((a, b) => order(a.row) - order(b.row) || a.viewport.localeCompare(b.viewport))
  const failed = results.filter((r) => r.outcome === 'fail').length
  const skipped = results.filter((r) => r.outcome === 'skip').length
  const md = ['| Check | Viewport | Result | What was checked and seen |', '|---|---|---|---|',
    ...results.map((r) => `| ${r.row}${CHECKS[r.row] ? `: ${CHECKS[r.row]}` : ''} | ${r.viewport} | ${r.outcome.toUpperCase()} | ${r.detail.replace(/\|/g, '\\|')} |`)].join('\n')
  fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify(results, null, 2))
  fs.writeFileSync(path.join(OUT, 'results.md'), `${md}\n`)
  console.log(`\n${md}\n`)
  console.log(failed ? `SP-PRODUCT-003 PACKAGE A HOSTED ACCEPTANCE: FAIL (${failed} failed${skipped ? `, ${skipped} not covered` : ''})`
    : `SP-PRODUCT-003 PACKAGE A HOSTED ACCEPTANCE: PASS${skipped ? ` (${skipped} not covered)` : ''}`)
  process.exit(failed ? 1 : 0)
})()
