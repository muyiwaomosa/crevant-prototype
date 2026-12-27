'use strict'
/**
 * SP-PRODUCT-003 v3.1 Packages B to F hosted acceptance (docs/sp-product-003/PACKAGE-F.md and the packages before it):
 * Add your take (C), threaded replies (D), the Activity Centre behind the bell (E) and the pilot view of My Split (F),
 * together, at mobile (390x844) and desktop (1440x900), against the hosted staging app only, with a screenshot of every
 * step for the founder's acceptance checklist. Run by the workflow "Staging acceptance" (suite pkgbf) after
 * scripts/db/staging-acceptance-ux13-accounts.sql -v purpose=pkgbf has checked that the five migrations are applied and
 * reactions, conversations, activity_centre and pilot_split are on, and seeded the run's accounts and content (with one
 * comment by Grace on each member's post), which scripts/db/staging-acceptance-accounts.sql removes afterwards:
 *
 *   STAGING_VERCEL_BYPASS_SECRET=... STAGING_ACCEPTANCE_PASSWORD=... node e2e/hosted/sp-product-003-bf.hosted.cjs
 *   node e2e/hosted/sp-product-003-bf.hosted.cjs --list      (the plan: checks and screenshot names; no secret, no network)
 *
 * Not covered by this run: the shadow engine (Package B) and its report are founder only, and no test account is a
 * founder. The rolled back SQL acceptance (suite sql, scripts/db/staging-acceptance/sp-product-003-bf.sql) runs the
 * engine as the founder; this run reports a SKIP row saying so, not a failure.
 *
 * Optional: RESULTS_DIR (default e2e-hosted-results: steps/ one screenshot per step, results.json and results.md,
 * nothing else), PKGBF_TIMEOUT_MS (default 20000, each wait).
 *
 * First, before any check, it reads what the app itself reads: reactions, conversations, activity_centre and
 * pilot_split on (the app's own app_features answer). If not, it fails at once, saying what is off, and runs nothing
 * else.
 *
 * The Vercel protection bypass secret is project-wide, so it goes to the approved staging host only, exactly as in
 * e2e/hosted/sp-product-003-pkga.hosted.cjs:
 *   - the app's address is the constant STAGING_HOST below (https); STAGING_URL, if set, must name exactly it;
 *   - the header is added per request by context.route, and only when the request's host is exactly STAGING_HOST; the
 *     request is fetched without following redirects (maxRedirects 0), so the header never follows a redirect, and the
 *     answer must come from STAGING_HOST; the Supabase API, fonts and every other host get the request untouched;
 *   - no context-wide headers, no bypass cookie, no service workers (every request passes the route);
 *   - a main-frame navigation to any other host fails the run;
 *   - nothing is recorded but screenshots: no HAR file and no video, and no request headers, bodies or console output
 *     are printed or saved (the app's own switch answer is read, never kept).
 *
 * Changes on staging: only as the run's own accounts, all removed with them (a take on Grace's post, a reply to her
 * comment, Notifications marked seen). The funnel recording call is answered locally, so no funnel row is written. No
 * money value is shown anywhere, and the pilot view is checked for one.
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
  C1: 'Add your take (Package C): the repost button on a creator\'s post offers Add your take; the composer shows the original, credited; the published take embeds the original and credits its creator',
  E1: 'The bell (Package E): a count on the bell for Grace\'s new comment; Notifications lists it, with who and what; opening Notifications clears the count',
  D1: 'Threaded replies (Package D): from the notification to the conversation, which says what is new; Reply under Grace\'s comment answers her in the thread and names her',
  E2: 'Activity history (Package E): Conversations lists the member\'s conversation; My Activity lists the member\'s own take and reply',
  TC1: 'Top comments (founder request, Dec 24): under a post with comments in a feed (Home, or the member\'s own profile), up to two of its comments with their authors and "View all N comments", which opens the comments view; a skip while design_v3 is off (no top comments then)',
  F1: 'The pilot view (Package F): My Split links to it; points, progress to 2,500, the checklist and milestones; says it is a simulation; milestones are not worth points; no money value',
}
// Screenshots, by check, in steps/ as <viewport>-<name>.png.
const STEPS = {
  C1: ['take-menu', 'take-composer', 'take-published'],
  E1: ['bell-count', 'notifications', 'bell-cleared'],
  D1: ['conversation-open', 'reply-threaded'],
  E2: ['activity-conversations', 'my-activity'],
  TC1: ['top-comments'],
  F1: ['split-pilot-entry', 'pilot-top', 'pilot-milestones'],
}
const BF_SWITCHES = ['reactions', 'conversations', 'activity_centre', 'pilot_split']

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
const TIMEOUT = Math.max(2000, Number(process.env.PKGBF_TIMEOUT_MS) || 20000)
const OUT = path.resolve(process.env.RESULTS_DIR || 'e2e-hosted-results')
const STEP_DIR = path.join(OUT, 'steps')
fs.mkdirSync(STEP_DIR, { recursive: true })

const ACCOUNT = (vp) => `acceptance-ux13-established-${vp}@staging-acceptance.invalid`
const CREATOR = { name: 'Acceptance Grace', username: 'acceptance_ux13_grace' }
// This run's mark on what it writes (removed with the run's accounts).
const RUN = `bf-${Date.now().toString(36)}`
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
    if (Array.isArray(ok) && ok[0] === 'skip') record(n, vp, 'skip', ok[1])
    else record(n, vp, ok ? 'pass' : 'fail', notes.join('; '))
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
// ---------------------------------------------------------------------------
// SP-PRODUCT-007H: with design_v2 on (the Signature/Porcelain header, no separate Conversations icon) the one bell also
// counts unread conversations, which reading them clears; opening Activity clears only the notifications. Read from the
// app's own switches in ready().
let mergedBell = false
// Top comments are part of the premium redesign (design_v3): with it off the feed has none (TC1 is a skip).
let designV3 = false
// Ready: what the app itself reads, once signed in. The four member switches of Packages C to F on.
async function ready(page) {
  await page.goto('about:blank')
  const body = (r) => Promise.race([r.json(), sleep(TIMEOUT).then(() => null)])
  const features = page.waitForResponse((r) => r.url().endsWith('/rest/v1/rpc/app_features') && r.request().method() === 'POST', { timeout: TIMEOUT * 1.5 })
    .then(body).catch(() => null)
  await page.goto(appUrl('/app/split'))
  const f = await features
  const off = f ? BF_SWITCHES.filter((k) => f[k] !== true) : BF_SWITCHES
  mergedBell = !!f && f.design_v2 === true
  designV3 = !!f && f.design_v3 === true
  videosOpen = !!f && f.video_posts === true
  const problems = []
  if (!f) problems.push('the app did not read its switches (app_features)')
  else if (off.length) problems.push(`switches off: ${off.join(', ')}`)
  return problems
}
const visible = (loc, ms = TIMEOUT) => loc.first().waitFor({ timeout: ms }).then(() => true, () => false)
// Founder decision (Dec 27, "limit reactions to video"): a take is a video, so React to this is offered only while video
// posts are open, and the take carries a small H.264 clip (the local journeys' fixture), never words alone.
let videosOpen = false
const TAKE_VIDEO = path.join(__dirname, '..', 'fixtures', 'video', 'h264-720p-3s.mp4')
const MONEY = /(?:CA|US)?\$\s?\d|\d+\s?(?:¢|cents?\b)|per 1,?000|dollars?/gi

async function member(browser, vp) {
  const ctx = await guardedContext(browser, vp)
  const page = await newPage(ctx)
  try {
    await signIn(page, ACCOUNT(vp))
    const problems = await ready(page)
    record('ready', vp, problems.length ? 'fail' : 'pass', problems.length ? problems.join('; ') : `${BF_SWITCHES.join(', ')} on, as the app reads them`)
    if (problems.length) return false

    // C1: a take on Grace's post, from React to this on Home (its own button beneath the action row since Dec 17).
    await check('C1', vp, page, async (notes) => {
      await openHome(page)
      const post = page.locator(`[data-testid="home-feed"] article[data-testid="post"][aria-label="Post by ${CREATOR.name}"]`).first()
      await post.scrollIntoViewIfNeeded()
      const offered = await visible(post.getByTestId('add-take'))
      await step(page, vp, 'take-menu')
      if (!offered && !videosOpen) {
        notes.push('video_posts is off on staging: React to this is offered only while video posts are open (reactions are videos since Dec 27), so no take can be made')
        return false
      }
      await post.getByTestId('add-take').click()
      await page.waitForURL(/\/app\/new\?take=/)
      const original = page.getByTestId('take-original')
      const shown = await visible(original)
      const credited = shown && flat(await original.innerText()).includes(CREATOR.name)
      await step(page, vp, 'take-composer')
      const text = `My take for the staging acceptance ${vp} ${RUN} (test data, removed after each run)`
      await page.locator('[data-composer-section="text"] textarea').fill(text)
      // A take is a video: the caption alone never shares; with the clip attached it does.
      const wordsAlone = await page.getByTestId('composer-needs-media').first().isVisible().catch(() => false)
      await page.getByTestId('media-input').first().setInputFiles(TAKE_VIDEO)
      await page.getByTestId('composer-needs-media').first().waitFor({ state: 'detached', timeout: TIMEOUT * 3 })
      notes.push(`video posts open ${videosOpen}; the caption alone waits for a video ${wordsAlone}`)
      await page.getByTestId('composer-bar').getByRole('button', { name: /^(Publish|Post|Share reaction)$/ }).click()
      await page.waitForURL(appUrl('/app'), { timeout: TIMEOUT * 3 })
      await page.getByRole('button', { name: 'View post' }).click()
      await page.waitForURL(/\/app\/post\/[0-9a-f-]+$/)
      const take = page.locator('article[data-testid="post"]').filter({ hasText: RUN }).first()
      await take.waitFor()
      const embed = take.getByTestId('reaction-embed')
      const embedded = await visible(embed)
      const attribution = embedded ? flat(await take.getByTestId('reaction-attribution').first().innerText().catch(() => '')) : ''
      await step(page, vp, 'take-published')
      notes.push(`Add your take offered ${offered}; the composer shows the original ${shown}, credited to Grace ${credited}; the published take embeds the original ${embedded}, attribution "${attribution.slice(0, 80)}"`)
      return offered && shown && credited && wordsAlone && embedded && attribution.includes(CREATOR.name)
    })

    // E1: the bell for Grace's comment, Notifications, then the count cleared.
    await check('E1', vp, page, async (notes) => {
      await openHome(page)
      const bell = page.getByTestId('header-activity').first()
      await bell.waitFor()
      const badge = page.getByTestId('activity-badge').first()
      const counted = await visible(badge)
      const count = counted ? flat(await badge.innerText()) : '0'
      await step(page, vp, 'bell-count')
      await bell.click()
      await page.waitForURL(/\/app\/activity/)
      const panel = page.getByTestId('activity-panel-notifications')
      await panel.waitFor()
      const item = panel.locator('[data-testid="activity-item"][data-kind="comment"]').filter({ hasText: CREATOR.name }).first()
      const listed = await visible(item)
      const words = listed ? flat(await item.innerText()) : ''
      await step(page, vp, 'notifications')
      // 007H: with the one bell (design_v2), Grace's comment also stays unread in its conversation until it is read, so
      // the conversation is opened (marking it read) before the count must be gone; otherwise as before.
      let read = 'not needed (separate Conversations icon)'
      if (mergedBell && listed) {
        await item.getByRole('link').last().click()
        await page.waitForURL(/\/app\/post\//)
        read = String(await visible(page.getByTestId('conversation')))
      }
      await openHome(page)
      await sleep(1500)
      const cleared = !(await page.getByTestId('activity-badge').first().isVisible().catch(() => false))
      await step(page, vp, 'bell-cleared')
      notes.push(`bell count "${count}"; Grace's comment listed ${listed} ("${words.slice(0, 90)}"); one bell ${mergedBell}, its conversation read ${read}; after opening, the count is gone ${cleared}`)
      return counted && Number(count.replace(/\D/g, '')) >= 1 && listed && cleared
    })

    // D1: from the notification to the conversation; a threaded reply to Grace.
    await check('D1', vp, page, async (notes) => {
      await page.goto(appUrl('/app/activity'))
      const panel = page.getByTestId('activity-panel-notifications')
      await panel.waitFor()
      await panel.locator('[data-testid="activity-item"][data-kind="comment"]').filter({ hasText: CREATOR.name }).first().getByRole('link').last().click()
      await page.waitForURL(/\/app\/post\//)
      const conv = page.getByTestId('conversation')
      await conv.waitFor()
      const grace = conv.getByTestId('comment').filter({ hasText: 'what a match' }).first()
      await grace.waitFor()
      await grace.scrollIntoViewIfNeeded()
      const state = flat(await conv.getByTestId('conversation-state').first().innerText().catch(() => ''))
      await step(page, vp, 'conversation-open')
      await grace.getByTestId('comment-reply').click()
      const box = conv.getByTestId('reply-box')
      await box.getByLabel(`Reply to ${CREATOR.name}`).fill(`Jollof, of course! ${vp} ${RUN} (test data)`)
      await box.getByRole('button', { name: 'Reply', exact: true }).click()
      const reply = conv.getByTestId('comment').filter({ hasText: RUN }).first()
      const posted = await visible(reply, TIMEOUT * 1.5)
      const to = posted ? flat(await reply.getByTestId('comment-reply-to').first().innerText().catch(() => '')) : ''
      if (posted) await reply.scrollIntoViewIfNeeded()
      await step(page, vp, 'reply-threaded')
      notes.push(`the notification opens the conversation; following state "${state}"; the reply posted ${posted}, naming "${to}"`)
      return posted && to.includes(CREATOR.name.split(' ')[1] || CREATOR.name)
    })

    // E2: Conversations and My Activity.
    await check('E2', vp, page, async (notes) => {
      await page.goto(appUrl('/app/activity'))
      await page.getByTestId('activity-tab-conversations').click()
      const convs = page.getByTestId('activity-panel-conversations')
      await convs.waitFor()
      const listed = await visible(convs.getByTestId('activity-conversation'))
      await step(page, vp, 'activity-conversations')
      await page.getByTestId('activity-tab-mine').click()
      const mine = page.getByTestId('activity-panel-mine')
      await mine.waitFor()
      await visible(mine.getByTestId('my-activity-item'))
      const kinds = await mine.getByTestId('my-activity-item').evaluateAll((els) => els.map((e) => e.getAttribute('data-kind')))
      await step(page, vp, 'my-activity')
      notes.push(`a conversation listed ${listed}; My Activity kinds: ${[...new Set(kinds)].join(', ') || 'none'}`)
      return listed && kinds.includes('take') && kinds.includes('comment')
    })

    // TC1: top comments under a post with comments (the member's own post has Grace's comment and the reply above).
    // Looked for on Home first, then on the member's own profile; nothing is written.
    await check('TC1', vp, page, async (notes) => {
      if (!designV3) return ['skip', 'design_v3 is off on Staging: no top comments under feed cards (the app as before)']
      const withComments = 'article[data-testid="post"]:has([data-testid="top-comments"])'
      await openHome(page)
      let where = 'Home'
      let card = page.locator(`[data-testid="home-feed"] ${withComments}`).first()
      if (!(await visible(card, TIMEOUT / 2))) {
        where = 'the member\'s profile'
        await page.goto(appUrl('/app/profile'))
        card = page.locator(`[data-testid="profile-posts"] ${withComments}`).first()
        if (!(await visible(card))) {
          notes.push('no post with comments showed top comments on Home or on the member\'s profile (the member\'s own post has Grace\'s comment)')
          return false
        }
      }
      await card.scrollIntoViewIfNeeded()
      const box = card.getByTestId('top-comments')
      await visible(box.getByTestId('top-comment'))
      const items = (await box.getByTestId('top-comment').allInnerTexts()).map(flat)
      const all = box.getByTestId('top-comments-view-all')
      const label = flat(await all.innerText())
      const ab = await all.boundingBox()
      const count = flat(await card.getByTestId('comment-toggle').innerText().catch(() => ''))
      await step(page, vp, 'top-comments')
      await all.click()
      const opened = await visible(card.getByTestId('inline-comments').or(page.getByRole('dialog').getByTestId('conversation')))
      const hidden = (await box.count()) === 0
      notes.push(`on ${where}: ${items.length} top comment(s) ${JSON.stringify(items.map((t) => t.slice(0, 60)))}; link "${label}" (${ab ? `${Math.round(ab.height)}px high` : 'no box'}), the post's count "${count}"; View all opens the comments view ${opened}, the preview gives way ${hidden}`)
      const n = Number((count.match(/\d[\d,]*/) || ['0'])[0].replace(/,/g, ''))
      const wantLabel = n === 1 ? 'View 1 comment' : `View all ${n} comments`
      return items.length >= 1 && items.length <= 2 && label === wantLabel && !!ab && ab.height >= 43.5 && opened && hidden
    })

    // F1: the pilot view.
    await check('F1', vp, page, async (notes) => {
      await page.goto(appUrl('/app/split'))
      const entry = page.getByTestId('split-pilot-entry').first()
      const linked = await visible(entry)
      if (linked) await entry.scrollIntoViewIfNeeded()
      await step(page, vp, 'split-pilot-entry')
      await entry.click()
      await page.waitForURL(/\/app\/split\/pilot$/)
      const pilot = page.getByTestId('pilot-split')
      await pilot.waitFor()
      // The page as the member sees it: the header and the simulation disclosure sit above the pilot body
      // (pilot-split), inside the same parent; the money scan covers all of it.
      const view = pilot.locator('xpath=..')
      const disclosureEl = view.getByTestId('pilot-disclosure')
      const disclosure = (await visible(disclosureEl)) ? flat(await disclosureEl.innerText()) : ''
      const points = await visible(pilot.getByTestId('pilot-points'))
      const progress = await visible(pilot.getByRole('progressbar'))
      const checklist = await visible(pilot.getByTestId('pilot-checklist'))
      await step(page, vp, 'pilot-top')
      // The milestones list (pilot-milestones) sits in its card under the explanation; the card is its parent.
      const milestones = pilot.getByTestId('pilot-milestones')
      const hasMilestones = await visible(milestones)
      if (hasMilestones) await milestones.scrollIntoViewIfNeeded()
      const milestoneCount = hasMilestones ? await milestones.locator('[data-testid^="pilot-milestone-"]').count() : 0
      const notWorth = hasMilestones && /Milestones are not worth points/.test(flat(await milestones.locator('xpath=..').innerText()))
      const text = flat(await view.innerText())
      const money = text.match(MONEY)
      await step(page, vp, 'pilot-milestones')
      notes.push(`linked from My Split ${linked}; disclosure "${disclosure.slice(0, 90)}"; points ${points}, progress bar ${progress}, checklist ${checklist}; milestones ${hasMilestones} (${milestoneCount}), "not worth points" ${notWorth}; money figures ${money ? money.join(', ') : 'none'}`)
      return linked && /simulat/i.test(disclosure) && points && progress && checklist && milestoneCount >= 1 && notWorth && !money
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
      if (!(await member(browser, vp))) throw new Error('the staging app is not ready for the Packages B to F acceptance (see the ready row); nothing else was run')
    }
  } catch (e) {
    record('run', 'both', 'fail', String(e && e.message ? e.message : e).split('\n')[0])
  } finally {
    if (browser) await browser.close().catch(() => {})
  }
  record('shadow-engine', 'both', 'skip', 'not covered by this run: the shadow engine (Package B) and its report are founder only, and no test account is a founder; the sql suite runs it as the founder (sp-product-003-bf.sql), and the report is on the founder\'s own checklist')
  const all = ['mobile', 'desktop'].flatMap((vp) => Object.values(STEPS).flat().map((s) => `${vp}-${s}.png`))
  const missing = all.filter((n) => !captured.has(n))
  record('screens', 'both', missing.length ? 'fail' : 'pass', missing.length ? `not captured: ${missing.join(', ')}` : `all ${all.length} step screenshots captured in steps/`)
  if (offHost.length) record('host', 'both', 'fail', [...new Set(offHost)].join('; '))
  else record('host', 'both', 'pass', `every page stayed on ${STAGING_HOST}; the bypass header went to it only`)

  const keys = Object.keys(CHECKS)
  const order = (r) => (r === 'bypass' ? -2 : r === 'ready' ? -1 : keys.includes(r) ? keys.indexOf(r) : 99)
  results.sort((a, b) => order(a.row) - order(b.row) || a.viewport.localeCompare(b.viewport))
  const failed = results.filter((r) => r.outcome === 'fail').length
  const skipped = results.filter((r) => r.outcome === 'skip').length
  const md = ['| Check | Viewport | Result | What was checked and seen |', '|---|---|---|---|',
    ...results.map((r) => `| ${r.row}${CHECKS[r.row] ? `: ${CHECKS[r.row]}` : ''} | ${r.viewport} | ${r.outcome.toUpperCase()} | ${r.detail.replace(/\|/g, '\\|')} |`)].join('\n')
  fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify(results, null, 2))
  fs.writeFileSync(path.join(OUT, 'results.md'), `${md}\n`)
  console.log(`\n${md}\n`)
  console.log(failed ? `SP-PRODUCT-003 PACKAGES B TO F HOSTED ACCEPTANCE: FAIL (${failed} failed${skipped ? `, ${skipped} not covered` : ''})`
    : `SP-PRODUCT-003 PACKAGES B TO F HOSTED ACCEPTANCE: PASS${skipped ? ` (${skipped} not covered)` : ''}`)
  process.exit(failed ? 1 : 0)
})()
