'use strict'
/**
 * SP-PRODUCT-005 hosted screenshots and light checks, for the founder's single consolidated acceptance review: the
 * SP-PRODUCT-005 experience at two phone widths (360x800 and 390x844, device scale factor 2), in light and dark,
 * against the hosted staging app only. Run by the workflow "Staging acceptance" (suite sp005) after
 * scripts/db/staging-acceptance-ux13-accounts.sql -v purpose=sp005 has checked that the SP-PRODUCT-005 migrations are
 * applied (no SP-PRODUCT-005 switch is required) and seeded the run's accounts and content, which
 * scripts/db/staging-acceptance-accounts.sql removes afterwards:
 *
 *   STAGING_VERCEL_BYPASS_SECRET=... STAGING_ACCEPTANCE_PASSWORD=... node e2e/hosted/sp-product-005.hosted.cjs
 *   node e2e/hosted/sp-product-005.hosted.cjs --list      (the plan: switches, screens and file names; no secret, no network)
 *
 * Before and after from the same run: first it reads the switches as the app itself reads them (the app's own
 * app_features answer, through the signed-in session) and records which SP-PRODUCT-005 switches are on. Each screen
 * belongs to one switch (SCREENS below), and its screenshot is named <area>-<width>-<theme>-<label>.png, label
 * "before" while that switch is off and "after" while it is on. Run now, with the switches off, it takes the before
 * set; run again once the founder has turned them on, the after set. It never changes a switch (only the founder may):
 * it calls no founder function, and any request to a switch-changing endpoint is refused locally and fails the run.
 *
 * Checks, true in both states (nothing is weakened when a switch is off): on every screen, no horizontal overflow at
 * 360 px; no console error from the app's own origin (and no uncaught page error); while live_points is off, no text
 * claiming a 50/50 split or reaction or creator-side earning (the 50/50 Split indicator, the points note, the live
 * guide). Gated on the recorded switches, never asserted while the founder has not turned them on: while
 * activity_feed (with activity_centre) is on, Activity's filter offers one labelled exactly "Comments and replies".
 *
 * Not covered by this run, reported as SKIP rows with the reason, not failures: a reaction's video picture in picture
 * (the seed writes no video; it is captured if Home shows a video reaction), and the reaction card while the seed
 * could make no reaction (reactions off).
 *
 * Optional: RESULTS_DIR (default e2e-hosted-results: screens/ one screenshot per screen, width and theme,
 * results.json and results.md, nothing else), SP005_TIMEOUT_MS (default 20000, each wait).
 *
 * The Vercel protection bypass secret is project-wide, so it goes to the approved staging host only, exactly as in
 * e2e/hosted/sp-product-003-bf.hosted.cjs:
 *   - the app's address is the constant STAGING_HOST below (https); STAGING_URL, if set, must name exactly it;
 *   - the header is added per request by context.route, and only when the request's host is exactly STAGING_HOST; the
 *     request is fetched without following redirects (maxRedirects 0), so the header never follows a redirect, and the
 *     answer must come from STAGING_HOST; the Supabase API, fonts and every other host get the request untouched;
 *   - no context-wide headers, no bypass cookie, no service workers (every request passes the route);
 *   - a main-frame navigation to any other host fails the run;
 *   - nothing is recorded but screenshots: no HAR file and no video, and no request headers, bodies or console output
 *     are printed or saved (console errors are counted by screen, never kept; the switch answer is reduced to on or off).
 *
 * Changes on staging: none of its own. It only signs in as the run's accounts and looks: it publishes, follows, likes
 * and comments nothing; choosing Activity's filter or a tab happens in the page. What the app itself records when a
 * member looks (views, Activity seen, a tour or tip closed) is on the run's accounts and removed with them. The funnel
 * recording call is answered locally, so no funnel row is written.
 *
 * Results: one row per screen, width and theme, pass, fail or skip (with the reason), the switches as read, and
 * "screens" (every planned screenshot captured). Exit 1 if any row fails.
 */
const fs = require('node:fs')
const path = require('node:path')

const STAGING_HOST = 'splitpost-app-git-staging-crevant.vercel.app'
const APP = `https://${STAGING_HOST}`
const BYPASS_HEADER = 'x-vercel-protection-bypass'

const WIDTHS = {
  360: { viewport: { width: 360, height: 800 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
  390: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
}
const THEMES = ['light', 'dark']
// The SP-PRODUCT-005 switches, recorded as the app reads them; never changed.
const SP005_SWITCHES = ['reaction_identity', 'profile_reactions', 'activity_feed', 'split_journey', 'guide_v2', 'community_champions',
  'champions_periods', 'live_points', 'reaction_permanence', 'founder_intelligence']
// Read too, to explain what is shown (never required): dark mode needs design_v2; the Activity feed needs activity_centre.
const CONTEXT_SWITCHES = ['design_v2', 'activity_centre', 'reactions', 'conversations']
// Each screen, the switch whose state names its screenshot (before off, after on), and what it shows.
const SCREENS = {
  home: { switch: 'reaction_identity', shows: 'Home feed, a reaction post near the top' },
  'reaction-card': { switch: 'reaction_identity', shows: 'a reaction post: the split card (after) or the embedded original (before)' },
  'reaction-pip': { switch: 'reaction_identity', shows: 'a video reaction with its picture in picture (only if Home shows one)' },
  'action-row': { switch: 'reaction_identity', shows: 'a post\'s action row (the reaction icon, after)' },
  profile: { switch: 'profile_reactions', shows: 'a creator\'s profile: header, stats and tabs' },
  'profile-grid': { switch: 'profile_reactions', shows: 'the profile grid' },
  activity: { switch: 'activity_feed', shows: 'Activity: the filter (after) or the tabs (before)' },
  'activity-conversation': { switch: 'activity_feed', shows: 'Activity: a conversation row (Comments and replies, after; Conversations, before)' },
  'my-split': { switch: 'split_journey', shows: 'My Split' },
  guide: { switch: 'guide_v2', shows: 'the guide (after) or Help and getting started (before)' },
  champions: { switch: 'champions_periods', shows: 'Community Champions, the leaderboard' },
}
const shotName = (area, w, theme, label) => `${area}-${w}-${theme}-${label}.png`
// While live_points is off nothing may claim a 50/50 split or earning on a reaction or the creator side.
const LIVE_ONLY_TEXT = [/\b50\s*\/\s*50\b/, /\b50\s*[-\u2013]\s*50\b/, /\bfifty[- ]fifty\b/i, /\bcreator side\b/i,
  /\bpoints from this reaction\b/i, /\breaction (?:authors?|creators?) earns?\b/i, /\bearn(?:s|ed|ings)?\b[^.]{0,40}\bfrom (?:this |your |a |each )?reactions?\b/i]
const LIVE_ONLY_TESTIDS = ['reaction-split-badge', 'reaction-split-explanation', 'reaction-points-note']

if (process.argv.includes('--list')) {
  const files = Object.keys(WIDTHS).flatMap((w) => THEMES.flatMap((t) => Object.keys(SCREENS).map((a) => shotName(a, w, t, '{before|after}'))))
  console.log(JSON.stringify({ widths: WIDTHS, themes: THEMES, switches: SP005_SWITCHES, screens: SCREENS, files }, null, 2))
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
const TIMEOUT = Math.max(2000, Number(process.env.SP005_TIMEOUT_MS) || 20000)
const OUT = path.resolve(process.env.RESULTS_DIR || 'e2e-hosted-results')
const SHOT_DIR = path.join(OUT, 'screens')
fs.mkdirSync(SHOT_DIR, { recursive: true })

// The seeded established members (scripts/db/staging-acceptance-ux13-accounts.sql), one per width.
const ACCOUNT = { 360: 'acceptance-ux13-established-mobile@staging-acceptance.invalid', 390: 'acceptance-ux13-established-desktop@staging-acceptance.invalid' }
const REACTOR = { name: 'Acceptance Maya', username: 'acceptance_ux13_maya' }
// The app's own theme choice (src/app/theme.ts): kept on the device; dark applies only while design_v2 is on.
const THEME_KEY = 'splitpost.theme'
// Requests that could change a switch: refused locally whatever the account (a member cannot anyway).
const SWITCH_WRITE = /\/rest\/v1\/(?:rpc\/(?:app_founder_set_switch|[a-z_]*set_(?:feature|switch)[a-z_]*)|feature_switches)\b/
const flat = (s) => String(s ?? '').replace(/\s+/g, ' ').trim()
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

// ---------------------------------------------------------------------------
const results = []
const offHost = []
const switchWrites = []
const captured = new Set()
const planned = new Set()
const switchesRead = {}
function record(row, viewport, outcome, detail) {
  results.push({ row: String(row), viewport, outcome, detail: flat(detail).slice(0, 500) })
  console.log(`${outcome.toUpperCase().padEnd(6)}  ${row} (${viewport})${detail ? `: ${flat(detail).slice(0, 500)}` : ''}`)
}

// ---------------------------------------------------------------------------
// The bypass, to the approved host only.
async function guardedContext(browser, w, theme) {
  const ctx = await browser.newContext({ ...WIDTHS[w], colorScheme: theme, serviceWorkers: 'block', locale: 'en-CA' })
  // The member's own theme choice, as Settings, Appearance keeps it on the device (only colours change).
  await ctx.addInitScript(([k, v]) => {
    try {
      window.localStorage.setItem(k, v)
    } catch {}
  }, [THEME_KEY, theme])
  await ctx.route('**/*', async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    if (SWITCH_WRITE.test(url.pathname)) {
      switchWrites.push(url.pathname)
      return route.abort()
    }
    // The funnel recording call is answered here, so the run writes no funnel row.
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
  return ctx
}
// Console errors from the app's own origin and uncaught page errors, counted by screen (their text is never kept).
function watchPage(page, errors) {
  page.on('framenavigated', (frame) => {
    if (frame !== page.mainFrame()) return
    const u = frame.url()
    if (u === 'about:blank') return
    const url = new URL(u)
    if (url.host !== STAGING_HOST || url.protocol !== 'https:') offHost.push(`the page went to another host (${url.host})`)
  })
  page.on('console', (msg) => {
    if (msg.type() !== 'error') return
    const src = msg.location()?.url || ''
    let host = ''
    try {
      host = new URL(src).host
    } catch {}
    if (host === STAGING_HOST) errors.push({ screen: errors.screen, kind: 'console', source: new URL(src).pathname })
  })
  page.on('pageerror', () => errors.push({ screen: errors.screen, kind: 'uncaught', source: '' }))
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
// What the app itself reads, once signed in, reduced to on or off (the answer is never kept).
async function readSwitches(page) {
  await page.goto('about:blank')
  const body = (r) => Promise.race([r.json(), sleep(TIMEOUT).then(() => null)])
  const features = page.waitForResponse((r) => r.url().endsWith('/rest/v1/rpc/app_features') && r.request().method() === 'POST', { timeout: TIMEOUT * 1.5 })
    .then(body).catch(() => null)
  await page.goto(appUrl('/app'))
  const f = await features
  if (!f || typeof f !== 'object') return null
  return Object.fromEntries([...SP005_SWITCHES, ...CONTEXT_SWITCHES].map((k) => [k, f[k] === true]))
}
// Moments, tips and the tour that would cover a screenshot: closed as a member would close them.
async function clearOverlays(page) {
  for (const id of ['education-first-follow', 'education-first-points']) {
    const m = page.getByTestId(id)
    if (await m.isVisible().catch(() => false)) await m.getByRole('button', { name: /^Close: / }).click().catch(() => {})
  }
  const tip = page.getByTestId('reaction-icon-tip-dismiss').first()
  if (await tip.isVisible().catch(() => false)) await tip.click().catch(() => {})
  if (await page.getByTestId('tour-overlay').isVisible().catch(() => false)) {
    await page.keyboard.press('Escape').catch(() => {})
    await sleep(300)
  }
}
async function settle(page) {
  await page.locator('main').first().waitFor().catch(() => {})
  await page.waitForLoadState('networkidle', { timeout: TIMEOUT }).catch(() => {})
  await sleep(800)
  await clearOverlays(page)
}
async function homeLoaded(page) {
  const loaded = page.locator('[data-testid="home-feed"][data-loaded="true"]')
  const note = page.locator('main [data-testid="error-note"]')
  await loaded.or(note).first().waitFor()
  if (await loaded.count()) return
  const code = await note.first().getAttribute('data-error-code').catch(() => null)
  throw new Error(`Home showed "Something went wrong" (error code ${code || 'not given'})`)
}
const visible = (loc, ms = TIMEOUT) => loc.first().waitFor({ timeout: ms }).then(() => true, () => false)
// Puts an element at the top of the screen, below the app's header.
async function toTop(loc) {
  await loc.evaluate((el) => {
    el.scrollIntoView({ block: 'start' })
    window.scrollBy(0, -72)
  })
  await sleep(400)
}

// The checks every screen gets, whatever the switches say.
async function screenChecks(page, w, sw, errors, screen, notes) {
  let ok = true
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  if (Number(w) === 360) {
    notes.push(`horizontal overflow ${overflow}px`)
    if (overflow > 1) ok = false
  }
  const errs = errors.filter((e) => e.screen === screen)
  notes.push(`app console errors ${errs.length}${errs.length ? ` (${[...new Set(errs.map((e) => e.kind + (e.source ? ' ' + e.source : '')))].join(', ').slice(0, 160)})` : ''}`)
  if (errs.length) ok = false
  if (!sw.live_points) {
    const text = flat(await page.locator('body').innerText().catch(() => ''))
    const claims = LIVE_ONLY_TEXT.map((re) => (text.match(re) || [])[0]).filter(Boolean)
    const marks = []
    for (const id of LIVE_ONLY_TESTIDS) if (await page.getByTestId(id).count()) marks.push(id)
    if (await page.locator('[data-engine="live_points"]').count()) marks.push('data-engine=live_points')
    notes.push(`live_points off: split or earning claims ${claims.length || marks.length ? [...claims.map((c) => `"${c}"`), ...marks].join(', ') : 'none'}`)
    if (claims.length || marks.length) ok = false
  }
  return ok
}

// ---------------------------------------------------------------------------
async function run(browser, w, theme) {
  const vp = `${w}-${theme}`
  const ctx = await guardedContext(browser, w, theme)
  const page = await ctx.newPage()
  page.setDefaultTimeout(TIMEOUT)
  const errors = []
  errors.screen = 'sign-in'
  watchPage(page, errors)
  try {
    await signIn(page, ACCOUNT[w])
    const sw = await readSwitches(page)
    if (!sw) {
      record('switches', vp, 'fail', 'the app did not read its switches (app_features); nothing else was run here')
      return
    }
    switchesRead[vp] = sw
    const signInErrors = errors.filter((e) => e.screen === 'sign-in').length
    record('sign-in', vp, signInErrors ? 'fail' : 'pass', `signed in as the run's member; app console errors ${signInErrors}`)
    const on = SP005_SWITCHES.filter((k) => sw[k])
    record('switches', vp, 'pass', `on: ${on.join(', ') || 'none'}; off: ${SP005_SWITCHES.filter((k) => !sw[k]).join(', ') || 'none'}; ` +
      `also design_v2 ${sw.design_v2 ? 'on' : 'off'}, activity_centre ${sw.activity_centre ? 'on' : 'off'}, reactions ${sw.reactions ? 'on' : 'off'}, conversations ${sw.conversations ? 'on' : 'off'} (as the app reads them; never changed)`)
    const dark = theme === 'dark' ? await page.evaluate(() => document.documentElement.getAttribute('data-theme') === 'dark') : false

    // One screen: open it, look, check, capture. prepare returns a skip reason, or nothing once the screen is ready.
    const screen = async (area, open, prepare) => {
      const label = sw[SCREENS[area].switch] ? 'after' : 'before'
      const file = shotName(area, w, theme, label)
      const notes = [`${SCREENS[area].switch} ${label === 'after' ? 'on' : 'off'}`]
      if (theme === 'dark') notes.push(dark ? 'dark applied' : 'dark not applied by the app (design_v2 off): shown as the app shows it')
      errors.screen = area
      try {
        if (open) await open()
        const skip = prepare ? await prepare(notes) : null
        if (skip) {
          record(area, vp, 'skip', [...notes, skip].join('; '))
          return
        }
        planned.add(file)
        const ok = await screenChecks(page, w, sw, errors, area, notes)
        await page.screenshot({ path: path.join(SHOT_DIR, file), fullPage: false }).then(() => captured.add(file), () => {})
        record(area, vp, ok ? 'pass' : 'fail', [`${file}`, ...notes].join('; '))
      } catch (e) {
        planned.add(file)
        await page.screenshot({ path: path.join(SHOT_DIR, file), fullPage: false }).then(() => captured.add(file), () => {})
        record(area, vp, 'fail', [...notes, String(e && e.message ? e.message : e).split('\n')[0]].join('; '))
      }
    }

    // Home and the reaction.
    const openHome = async () => {
      await page.goto(appUrl('/app'))
      await homeLoaded(page)
      await settle(page)
      await page.evaluate(() => window.scrollTo(0, 0))
    }
    const feed = page.locator('[data-testid="home-feed"] article[data-testid="post"]')
    const reactionPost = feed.filter({ has: page.locator('[data-testid="reaction-split-card"], [data-testid="reaction-immersive"], [data-testid="reaction-embed"], [data-testid="reaction-identity"]') })
    await screen('home', openHome, async (notes) => {
      const found = await visible(reactionPost, TIMEOUT / 2)
      notes.push(found ? 'a reaction post is on Home' : 'no reaction post on Home (the seed makes one only while reactions is on)')
      await page.evaluate(() => window.scrollTo(0, 0))
      return null
    })
    await screen('reaction-card', openHome, async (notes) => {
      const post = reactionPost.filter({ hasText: REACTOR.name }).first()
      if (!(await visible(post, TIMEOUT / 2))) return 'not covered: no reaction post on Home to show (reactions off, so the seed could make none)'
      await toTop(post)
      const split = await post.getByTestId('reaction-split-card').count()
      const embed = await post.getByTestId('reaction-embed').count()
      notes.push(`split card ${split > 0}, embedded original ${embed > 0}`)
      return null
    })
    await screen('reaction-pip', openHome, async (notes) => {
      const immersive = page.locator('[data-testid="home-feed"] [data-testid="reaction-immersive"]').first()
      if (!(await visible(immersive, TIMEOUT / 4))) return 'not covered: no video reaction on Home (the seed writes no video); the picture in picture is on the founder\'s own checklist'
      await toTop(immersive)
      notes.push(`layout ${await immersive.getAttribute('data-layout')}`)
      return null
    })
    await screen('action-row', openHome, async (notes) => {
      const post = (await reactionPost.count()) ? reactionPost.first() : feed.first()
      const row = post.getByTestId('post-actions')
      await row.waitFor()
      await row.evaluate((el) => el.scrollIntoView({ block: 'center' }))
      await sleep(400)
      const icon = await row.getByTestId('react-icon').count()
      notes.push(`reaction icon in the row ${icon > 0}`)
      return null
    })

    // A creator's profile (Maya: a post, a repost and, while reactions is on, a reaction).
    const openProfile = async () => {
      await page.goto(appUrl(`/app/u/${REACTOR.username}`))
      await settle(page)
      await page.evaluate(() => window.scrollTo(0, 0))
    }
    await screen('profile', openProfile, async (notes) => {
      const tabs = await visible(page.getByTestId('profile-tabs'), TIMEOUT / 2)
      const reactionsTab = await page.locator('#profile-tab-reactions').count()
      notes.push(`tabs ${tabs}, Reactions tab ${reactionsTab > 0}`)
      return null
    })
    await screen('profile-grid', openProfile, async (notes) => {
      const grid = page.getByTestId('profile-grid')
      const has = await visible(grid, TIMEOUT / 2)
      if (has) await toTop(grid)
      else await page.evaluate(() => window.scrollTo(0, Math.round(window.innerHeight * 0.6)))
      notes.push(has ? `grid tiles ${await grid.getByTestId('grid-tile').count()}` : 'no grid on this profile (the list as the app shows it)')
      return null
    })

    // Activity: the filter, and a conversation row.
    const feedOn = sw.activity_feed && sw.activity_centre
    const openActivity = async () => {
      await page.goto(appUrl('/app/activity'))
      await settle(page)
      await page.evaluate(() => window.scrollTo(0, 0))
    }
    await screen('activity', openActivity, async (notes) => {
      const f = await visible(page.getByTestId('activity-feed'), TIMEOUT / 2)
      notes.push(`the feed ${f}, the tabs ${await page.getByTestId('activity-tabs').count() > 0}`)
      return null
    })
    // Gated: only while the founder has turned the feed on.
    if (!sw.activity_feed) record('comments-filter', vp, 'skip', 'activity_feed is off: the filter is not asserted until the founder turns it on')
    else if (!sw.activity_centre) record('comments-filter', vp, 'skip', 'activity_feed is on but activity_centre is off, so the app shows no Activity feed; not asserted')
    else {
      const labels = await page.getByTestId('activity-filter').locator('option').allInnerTexts().catch(() => [])
      const exact = labels.map((l) => l.trim()).includes('Comments and replies')
      record('comments-filter', vp, exact ? 'pass' : 'fail', `filter options: ${labels.map((l) => `"${l.trim()}"`).join(', ') || 'none (no filter)'}`)
    }
    await screen('activity-conversation', null, async (notes) => {
      if (feedOn) {
        await page.getByTestId('activity-filter').selectOption('comments')
        const row = page.getByTestId('activity-row').first()
        const has = await visible(row, TIMEOUT / 2)
        if (has) await row.evaluate((el) => el.scrollIntoView({ block: 'center' }))
        notes.push(`Comments and replies chosen; a row ${has}${has ? ` (${await row.getAttribute('data-kind')})` : ''}`)
      } else {
        const tab = page.getByTestId('activity-tab-conversations')
        if (await tab.count()) {
          await tab.click()
          const row = page.getByTestId('activity-conversation').first()
          const has = await visible(row, TIMEOUT / 2)
          if (has) await row.evaluate((el) => el.scrollIntoView({ block: 'center' }))
          notes.push(`Conversations tab; a conversation row ${has}`)
        } else notes.push('no Conversations tab (conversations off): Activity as the app shows it')
      }
      await sleep(400)
      return null
    })

    // My Split, the guide (Help and getting started before guide_v2), Champions.
    await screen('my-split', async () => {
      await page.goto(appUrl('/app/split'))
      await settle(page)
      await page.evaluate(() => window.scrollTo(0, 0))
    })
    await screen('guide', async () => {
      await page.goto(appUrl(sw.guide_v2 ? '/app/guide' : '/app/help'))
      await settle(page)
      await page.evaluate(() => window.scrollTo(0, 0))
    }, async (notes) => {
      notes.push(sw.guide_v2 ? `the guide page ${await page.getByTestId('guide-page').count() > 0}` : 'guide_v2 off: Help and getting started, where the guidance is today')
      return null
    })
    await screen('champions', async () => {
      await page.goto(appUrl('/app/split/champions'))
      await settle(page)
      await page.evaluate(() => window.scrollTo(0, 0))
    }, async (notes) => {
      const p = page.getByTestId('champions-page').first()
      const shown = await visible(p, TIMEOUT / 2)
      notes.push(shown ? `the board${(await p.getAttribute('data-periods')) === 'true' ? ', with periods' : ''}` : 'no Champions board (community_champions off): as the app shows it')
      return null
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
    record('bypass', 'all', b, detail)
    if (b !== 'pass') throw new Error('the protection bypass does not work as expected; nothing else was run')
    browser = await chromium.launch()
    for (const w of Object.keys(WIDTHS)) {
      for (const theme of THEMES) {
        try {
          await run(browser, w, theme)
        } catch (e) {
          record('run', `${w}-${theme}`, 'fail', String(e && e.message ? e.message : e).split('\n')[0])
        }
      }
    }
  } catch (e) {
    record('run', 'all', 'fail', String(e && e.message ? e.message : e).split('\n')[0])
  } finally {
    if (browser) await browser.close().catch(() => {})
  }
  // The switches must read the same throughout, or a set mixes before and after.
  const seen = [...new Set(Object.values(switchesRead).map((s) => JSON.stringify(s)))]
  if (seen.length > 1) record('switches-steady', 'all', 'fail', 'the switches changed during the run, so the set mixes before and after; run it again')
  const missing = [...planned].filter((n) => !captured.has(n))
  record('screens', 'all', missing.length || !planned.size ? 'fail' : 'pass', missing.length ? `not captured: ${missing.join(', ')}` : `all ${planned.size} planned screenshots captured in screens/`)
  if (switchWrites.length) record('switches-untouched', 'all', 'fail', `a request to change a switch was refused locally: ${[...new Set(switchWrites)].join(', ')}`)
  else record('switches-untouched', 'all', 'pass', 'no request to change a switch was made')
  if (offHost.length) record('host', 'all', 'fail', [...new Set(offHost)].join('; '))
  else record('host', 'all', 'pass', `every page stayed on ${STAGING_HOST}; the bypass header went to it only`)

  const areas = Object.keys(SCREENS)
  const order = (r) => (r === 'bypass' ? -3 : r === 'switches' ? -2 : r === 'sign-in' ? -1 : areas.includes(r) ? areas.indexOf(r) : r === 'comments-filter' ? areas.indexOf('activity') + 0.5 : 99)
  results.sort((a, b) => order(a.row) - order(b.row) || a.viewport.localeCompare(b.viewport, 'en', { numeric: true }))
  const failed = results.filter((r) => r.outcome === 'fail').length
  const skipped = results.filter((r) => r.outcome === 'skip').length
  const first = Object.values(switchesRead)[0]
  const switchMd = first
    ? ['| Switch | As the app reads it | Screens named |', '|---|---|---|',
        ...SP005_SWITCHES.map((k) => `| ${k} | ${first[k] ? 'ON' : 'off'} | ${areas.filter((a) => SCREENS[a].switch === k).map((a) => `${a} (${first[k] ? 'after' : 'before'})`).join(', ') || '(none here)'} |`)].join('\n')
    : 'The switches could not be read.'
  const md = ['| Check | Width and theme | Result | What was checked and seen |', '|---|---|---|---|',
    ...results.map((r) => `| ${r.row}${SCREENS[r.row] ? `: ${SCREENS[r.row].shows}` : ''} | ${r.viewport} | ${r.outcome.toUpperCase()} | ${r.detail.replace(/\|/g, '\\|')} |`)].join('\n')
  fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify({ switches: first || null, screenshots: [...captured].sort(), results }, null, 2))
  fs.writeFileSync(path.join(OUT, 'results.md'), `#### SP-PRODUCT-005 switches (read only; only the founder changes them)\n\n${switchMd}\n\n#### Checks and screenshots\n\n${md}\n`)
  console.log(`\n${switchMd}\n\n${md}\n`)
  console.log(failed ? `SP-PRODUCT-005 HOSTED SCREENSHOTS AND CHECKS: FAIL (${failed} failed${skipped ? `, ${skipped} not covered` : ''})`
    : `SP-PRODUCT-005 HOSTED SCREENSHOTS AND CHECKS: PASS${skipped ? ` (${skipped} not covered)` : ''}`)
  process.exit(failed ? 1 : 0)
})()
