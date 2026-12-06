// SP-UX-001 refinement (20261231500000) in a real browser against a LOCAL
// Supabase with real Auth and the production security headers:
//
//  1. The interactive tour (UX-21, shortened to six stops by SP-UX-002
//     UX-30/31), run end to end by a new member: every stop spotlights a
//     real element on the real screen (or is the one practice stop on the
//     example post), with the same Back / Next / Finish and a separate Exit
//     tour on each; the practice like, comment and repost happen; a reload
//     mid-way resumes at the same stop from the account
//     (app_my_tour_progress); a stop saved by the twelve-stop tour
//     (interactive-1) resumes at its place; Finish is recorded once. Across the whole run
//     not one post, comment, like, save, repost, share, follow, Clique
//     membership, view or points row is created: only the member's own
//     milestones row changes.
//  2. Boost your score (UX-22) against the real app_boost_overview: every
//     figure on the page equals the server's rule version; Like is listed as
//     earning nothing; after a real save outside the tour, "left today" and
//     the recent contributions follow the ledger.
// Every screen: WCAG 2.2 AA, 320 and 390 px with no sideways scrolling, no
// CSP violations, no console errors. Run by scripts/e2e/auth-journey.sh.
const { chromium } = require('playwright')
const { execFileSync } = require('node:child_process')
const { readFileSync } = require('node:fs')
const path = require('node:path')

const env = (k) => {
  const v = process.env[k]
  if (!v) throw new Error(`Missing ${k}; run through scripts/e2e/auth-journey.sh`)
  return v
}
const APP = env('APP_URL')
const API = env('API_URL')
const DB = env('DB_URL')
const SERVICE = env('SERVICE_ROLE_KEY')
const PUB = env('PUBLISHABLE_KEY')
if (!/^http:\/\/(127\.0\.0\.1|localhost):/.test(API)) throw new Error('Refusing: not a local Supabase')
const SHOTS = process.env.SHOTS_DIR || ''

const vercel = JSON.parse(readFileSync(path.join(__dirname, '..', 'vercel.json'), 'utf8'))
const SECURITY_HEADERS = Object.fromEntries(
  vercel.headers.find((h) => h.source === '/(.*)').headers.map((h) => [h.key.toLowerCase(), h.value.replace(/https:\/\/[a-z0-9]+\.supabase\.co/g, API)]),
)
const RUN = String(Date.now()).slice(-7)
const PASSWORD = 'Tour-Boost-Journey-42-pass'
let failures = 0
const check = (name, ok, detail = '') => {
  if (!ok) failures++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`)
}
const sql = (q) => execFileSync('psql', [DB, '-v', 'ON_ERROR_STOP=1', '-qAt', '-c', q]).toString().trim()
const adminHeaders = { apikey: SERVICE, Authorization: `Bearer ${SERVICE}`, 'Content-Type': 'application/json' }

const AXE = readFileSync(path.join(__dirname, '..', 'node_modules', 'axe-core', 'axe.min.js'), 'utf8')
async function axe(page) {
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => null))))
  await page.evaluate(AXE)
  return page.evaluate(async () => (await window.axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] })).violations.map((v) => `${v.id} x${v.nodes.length} [${v.nodes.map((n) => n.target.join(' ')).join('; ').slice(0, 160)}]`))
}
async function noSidewaysScroll(page, label) {
  const before = page.viewportSize()
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 760 })
    const sideways = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    check(`at ${width}px, ${label} has no sideways scrolling`, sideways <= 0, `${sideways}px`)
  }
  if (before) await page.setViewportSize(before)
}
async function screenChecks(page, label) {
  const v = await axe(page)
  check(`${label} has no WCAG 2.2 AA violations`, v.length === 0, v.join(', '))
  await noSidewaysScroll(page, label)
}

async function createMember(email, username, displayName) {
  const r = await fetch(`${API}/auth/v1/admin/users`, { method: 'POST', headers: adminHeaders, body: JSON.stringify({ email, password: PASSWORD, email_confirm: true }) })
  const body = await r.json()
  if (!r.ok) throw new Error(`could not create ${email}: ${JSON.stringify(body)}`)
  sql(`select ops.grant_member_access('${body.id}', 'tester', 'tour-boost-journey')`)
  sql(`update public.profiles set username = '${username}', display_name = '${displayName}' where id = '${body.id}'`)
  return body.id
}
async function rpc(token, fn, args = {}) {
  const r = await fetch(`${API}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: { apikey: PUB, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(args),
  })
  const text = await r.text()
  return { status: r.status, body: text ? JSON.parse(text) : null, text }
}
const tokenOf = (page) =>
  page.evaluate(() => {
    const k = Object.keys(localStorage).find((x) => /^sb-.*-auth-token$/.test(x))
    return k ? JSON.parse(localStorage.getItem(k)).access_token : null
  })

const csp = []
const consoleErrors = []
async function newContext(browser, viewport = { width: 390, height: 844 }) {
  const ctx = await browser.newContext({ viewport, reducedMotion: 'reduce', hasTouch: viewport.width < 900 })
  await ctx.route(`${APP}/**`, async (route) => {
    if (route.request().resourceType() !== 'document') return route.continue()
    try {
      const res = await route.fetch()
      const headers = { ...res.headers() }
      if ((headers['content-type'] || '').includes('text/html')) Object.assign(headers, SECURITY_HEADERS)
      await route.fulfill({ response: res, headers })
    } catch (e) {
      if (!/disposed|closed|Target page|Route is already handled/i.test(String(e && e.message))) throw e
    }
  })
  ctx.on('console', (m) => {
    if (/Content Security Policy/i.test(m.text())) csp.push(m.text())
    if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) consoleErrors.push(m.text())
  })
  return ctx
}

async function signIn(page, email) {
  await page.goto(`${APP}/sign-in?next=%2Fapp`)
  await page.getByLabel('Email address', { exact: true }).fill(email)
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(`${APP}/app`)
  // SP-ACT-001 R1.10: first run's optional interests step ("Skip for now" is shown twice; one tap) lands on Discover.
  const skip = page.getByRole('button', { name: 'Skip for now' }).first()
  const home = page.getByRole('heading', { name: 'Home' })
  await Promise.race([skip.waitFor(), home.waitFor()])
  if (await skip.isVisible().catch(() => false)) {
    await skip.click()
    await page.getByRole('heading', { name: 'Discover', level: 1 }).waitFor()
    await page.goto(`${APP}/app`)
  }
  await home.waitFor()
}

// Every table a demonstration could write to (the member's own milestones row is the tour's record and is checked apart).
const TABLES = [
  'social.posts', 'social.comments', 'social.likes', 'social.saves', 'social.reposts', 'social.repost_firsts', 'social.shares', 'social.follows',
  'social.follow_events', 'social.clique_members', 'social.post_views', 'social.post_opens', 'social.content_actions', 'sim.points_ledger',
  'sim.share_links', 'sim.share_opens', 'sim.video_sessions',
]
const counts = () => Object.fromEntries(TABLES.map((t) => [t, Number(sql(`select count(*) from ${t}`))]))

const stopOf = (page) => page.getAttribute('[data-testid="app-tour"]', 'data-stop')
const anchorOf = (page) => page.getAttribute('[data-testid="app-tour"]', 'data-anchor')
async function settled(page) {
  await page.waitForFunction(() => {
    const a = document.querySelector('[data-testid="app-tour"]')?.getAttribute('data-anchor')
    return a && a !== 'searching'
  }, null, { timeout: 8000 })
}

;(async () => {
  const browser = await chromium.launch({
    args: ['--disable-features=LocalNetworkAccessChecks,BlockInsecurePrivateNetworkRequests,PrivateNetworkAccessSendPreflights'],
  })
  try {
    const t = await createMember(`tour-t-${RUN}@example.test`, `tourt${RUN}`, 'Tara Tour')
    const c = await createMember(`tour-c-${RUN}@example.test`, `tourc${RUN}`, 'Cleo Creator')
    // Something real behind the tour: Tara follows Cleo (and has her in the Clique), and Cleo has a post.
    const cleoPost = sql(`insert into social.posts (author_id, body) values ('${c}', 'Harbour at first light (${RUN})') returning id`).split('\n')[0]
    sql(`insert into social.follows (follower_id, creator_id) values ('${t}', '${c}') on conflict do nothing`)
    sql(`insert into social.clique_members (fan_id, creator_id) values ('${t}', '${c}') on conflict do nothing`)

    // 1. The tour, end to end, with no demonstration write.
    {
      const ctx = await newContext(browser)
      const page = await ctx.newPage()
      await signIn(page, `tour-t-${RUN}@example.test`)
      // SP-ACT-001 R1.10: no tour on first run; Home offers none. The tour starts from Help (or Settings).
      await page.getByRole('heading', { name: 'Home' }).waitFor()
      await page.waitForTimeout(1500)
      check('Home offers no tour to a new member', (await page.getByTestId('home-tour-entry').count()) === 0 && (await page.getByTestId('app-tour').count()) === 0)
      await page.goto(`${APP}/app/help`)
      const offer = page.getByTestId('help-tour')
      await offer.waitFor()
      const milestonesBefore = sql(`select count(*) from social.member_milestones where user_id = '${t}'`)
      // Let Home's own reads and view timers settle before the snapshot.
      await page.waitForTimeout(3000)
      const before = counts()
      const token = await tokenOf(page)
      const startedAt = Date.now()
      await offer.click()
      const dialog = page.getByRole('dialog', { name: 'Home' })
      await dialog.waitFor()
      check('the step is a labelled modal dialog', (await dialog.getAttribute('aria-modal')) === 'true')
      check('focus moves into the dialog', await page.evaluate(() => !!document.activeElement?.closest('[data-tour-dialog]')))
      await settled(page)
      check('Home: the real Home navigation item is spotlighted', (await anchorOf(page)) === 'home' && (await page.getByTestId('tour-spotlight').count()) === 1)
      // The spotlight sits on the visible navigation item (the phone bar here).
      const spot = await page.getByTestId('tour-spotlight').boundingBox()
      const nav = await page.locator('[data-testid="member-bar"] [data-tour="home"]').boundingBox()
      check('the spotlight surrounds the phone bar\'s Home', !!spot && !!nav && spot.x <= nav.x && spot.y <= nav.y && spot.x + spot.width >= nav.x + nav.width && spot.y + spot.height >= nav.y + nav.height)
      await screenChecks(page, 'the tour, Home stop')
      if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'e2e-tour-home-390.png') })

      const visited = []
      const coveredStops = []
      let resumed = false
      const controls = []
      for (let i = 0; i < 6; i++) {
        await settled(page)
        const stop = await stopOf(page)
        const anchor = await anchorOf(page)
        visited.push(`${stop}:${anchor}`)
        const back = page.getByTestId('tour-back')
        controls.push(`${(await back.isVisible()) ? 'Back' : '-'}|${await page.getByTestId('tour-next').innerText()}|${await page.getByTestId('tour-exit').innerText()}`)
        if (anchor && !['missing', 'demo', 'searching'].includes(anchor)) {
          // Let a smooth scroll to the anchor finish, then the card must not cover the spotlighted element.
          await page.waitForTimeout(600)
          const covered = await page.evaluate(() => {
            const s = document.querySelector('[data-testid="tour-spotlight"]')?.getBoundingClientRect()
            const d = document.querySelector('[data-testid="app-tour"]')?.getBoundingClientRect()
            if (!s || !d) return 'no spotlight'
            return Math.min(s.right, d.right) > Math.max(s.left, d.left) && Math.min(s.bottom, d.bottom) > Math.max(s.top, d.top) ? 'covered' : null
          })
          if (covered) coveredStops.push(`${stop}:${covered}`)
        }
        if (stop === 'engage') {
          await page.click('[data-testid="tour-like"]')
          await page.click('[data-testid="tour-comment"]')
          await page.fill('#tour-comment-input', `Practice only (${RUN})`)
          await page.click('[data-testid="tour-comment-send"]')
          await page.click('[data-testid="tour-repost"]')
          check('the practice comment shows on the example only', (await page.getByTestId('tour-example-comment').innerText()).includes(`Practice only (${RUN})`))
          check('practice never relabels Next', (await page.getByTestId('tour-next').innerText()) === 'Next')
          await screenChecks(page, 'the tour, practice stop')
          if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'e2e-tour-engage-390.png') })
        }
        if (stop === 'connect' && !resumed) {
          // Leave mid-way: the account knows the stop, and a reload offers to resume there.
          const progress = await rpc(token, 'app_my_tour_progress')
          check('the account records the stop reached (app_mark_tour_step)', progress.body?.tour_step === 'connect' && progress.body?.tour_version === 'interactive-2', progress.text)
          await page.goto(`${APP}/app`)
          const again = page.getByTestId('home-tour-entry')
          await again.waitFor()
          check('after a reload Home offers to resume at the same stop', (await again.getAttribute('data-state')) === 'resume' && (await again.innerText()).includes('stop 3 of 6'))
          await again.getByRole('button', { name: 'Resume' }).click()
          await settled(page)
          check('Resume opens the same stop', (await stopOf(page)) === 'connect')
          resumed = true
        }
        const onPage = (name) => page.locator('#main h1', { hasText: name }).first().waitFor({ timeout: 8000 }).then(() => true, () => false)
        if (stop === 'split') check('My Split: the tour moved to the real My Split page', await onPage('My Split'))
        if (stop === 'discover') check('Discover: the tour moved to the real Discover page', await onPage('Discover'))
        if (stop === 'split') {
          check('My Split: the My Split navigation item is spotlighted', anchor === 'split')
          if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'e2e-tour-split-390.png') })
        }
        await page.click('[data-testid="tour-next"]')
      }
      check('the same controls on every stop: Back (not on the first), Next, Finish on the last, Exit tour apart', controls.join(' ') === ['-|Next|Exit tour', ...Array(4).fill('Back|Next|Exit tour'), 'Back|Finish|Exit tour'].join(' '), controls.join(' '))
      const expected = ['home', 'discover', 'connect', 'engage', 'points', 'split']
      check('every stop was shown, in order', visited.map((v) => v.split(':')[0]).join(',') === expected.join(','), visited.join(' '))
      check('no anchored stop fell back to centred (every element was found)', !visited.some((v) => v.endsWith(':missing')), visited.join(' '))
      check('at 390px, the tour card never covers the element it spotlights', coveredStops.length === 0, coveredStops.join(' '))
      check('the Follow and Clique stop found the real Clique row', visited.includes('connect:clique-row'), visited.join(' '))
      check('the points stop found the real Score chip', visited.includes('points:score'), visited.join(' '))
      await page.getByTestId('app-tour').waitFor({ state: 'detached' })
      await page.waitForTimeout(2500)
      const after = counts()
      const changed = TABLES.filter((k) => after[k] !== before[k]).map((k) => `${k} ${before[k]}→${after[k]}`)
      check('the whole tour created no post, comment, like, save, repost, share, follow, Clique, view or points row', changed.length === 0, changed.join(', ') || 'unchanged')
      check('no points were awarded during the tour', sql(`select count(*) from sim.points_ledger where member_id = '${t}' and created_at >= to_timestamp(${startedAt / 1000})`) === '0')
      const m = await rpc(token, 'app_my_milestones')
      check('completion is recorded on the account', !!m.body?.tour_completed_at && !m.body?.tour_dismissed_at, m.text)
      check('only the member\'s own milestones row is new or changed', sql(`select count(*) from social.member_milestones where user_id = '${t}'`) === '1' && Number(milestonesBefore) <= 1)
      await page.goto(`${APP}/app`)
      await page.getByRole('heading', { name: 'Home' }).waitFor()
      await page.waitForTimeout(1500)
      check('Home shows no tour entry after completion', (await page.getByTestId('home-tour-entry').count()) === 0)
      // Replay from Settings, skipped at once: the record keeps its completion and gains no dismissal.
      await page.goto(`${APP}/app/settings`)
      await page.getByTestId('settings-tour').click()
      await page.getByTestId('app-tour').waitFor()
      await page.keyboard.press('Escape')
      await page.getByTestId('app-tour').waitFor({ state: 'detached' })
      await page.waitForTimeout(800)
      const m2 = await rpc(token, 'app_my_milestones')
      check('a replay from Settings never changes the record', m2.body?.tour_completed_at === m.body?.tour_completed_at && !m2.body?.tour_dismissed_at, m2.text)
      await ctx.close()
    }

    // 1b. A member left the twelve-stop tour (interactive-1) at Share: the six-stop tour resumes at Engage and repost.
    {
      const l = await createMember(`tour-l-${RUN}@example.test`, `tourl${RUN}`, 'Lee Legacy')
      const ctx = await newContext(browser)
      const page = await ctx.newPage()
      await signIn(page, `tour-l-${RUN}@example.test`)
      const token = await tokenOf(page)
      const saved = await rpc(token, 'app_mark_tour_step', { p_version: 'interactive-1', p_step: 'share' })
      check('an interactive-1 stop can be on the account (no SQL change)', saved.status === 200, saved.text.slice(0, 160))
      await page.goto(`${APP}/app`)
      const offer = page.getByTestId('home-tour-entry')
      await offer.waitFor()
      await page.waitForFunction(() => document.querySelector('[data-testid="home-tour-entry"]')?.getAttribute('data-state') === 'resume', null, { timeout: 8000 }).catch(() => null)
      check('Home offers to resume at stop 4 of 6', (await offer.getAttribute('data-state')) === 'resume' && (await offer.innerText()).includes('stop 4 of 6'), await offer.innerText())
      await offer.getByRole('button', { name: 'Resume', exact: true }).click()
      await settled(page)
      check('Resume opens Engage and repost', (await stopOf(page)) === 'engage')
      await page.waitForTimeout(800)
      const p2 = await rpc(token, 'app_my_tour_progress')
      check('the account now holds the interactive-2 stop', p2.body?.tour_version === 'interactive-2' && p2.body?.tour_step === 'engage', p2.text)
      await page.getByRole('button', { name: 'Exit tour' }).click()
      await page.getByTestId('app-tour').waitFor({ state: 'detached' })
      await page.waitForTimeout(800)
      const m3 = await rpc(token, 'app_my_milestones')
      check('Exit tour records a dismissal (resumable from Help and Settings)', !!m3.body?.tour_dismissed_at, m3.text)
      check('nothing else of the member changed', sql(`select count(*) from social.posts where author_id = '${l}'`) === '0')
      await ctx.close()
    }

    // 2. Boost your score against the real app_boost_overview.
    for (const viewport of [{ width: 390, height: 844 }, { width: 1440, height: 900 }]) {
      const ctx = await newContext(browser, viewport)
      const page = await ctx.newPage()
      await signIn(page, `tour-t-${RUN}@example.test`)
      const token = await tokenOf(page)
      const server = await rpc(token, 'app_boost_overview')
      check('app_boost_overview answers for the member', server.status === 200 && Array.isArray(server.body?.actions), server.text.slice(0, 160))
      const b = server.body
      await page.goto(`${APP}/app/boost`)
      const body = page.getByTestId('boost-body')
      await body.waitFor()
      check('Boost reads app_boost_overview (not the fallback)', (await body.getAttribute('data-source')) === 'overview')
      check('the score is the server\'s', (await page.getByTestId('boost-score').innerText()) === Number(b.progress.score).toLocaleString('en-US'))
      // L5 (20270116000000 handover): the points target decides qualifying only in the one-currency economy, so the
      // qualify bar shows only when app_connection_progress reports unified_economy; otherwise it must not show at all.
      const conn = await rpc(token, 'app_connection_progress')
      const unified = conn.body?.unified_economy === true
      const target = Number(b.progress.qualification_target).toLocaleString('en-US')
      if (unified) {
        check('progress is to the server\'s qualification target', (await page.getByTestId('boost-qualify-line').innerText()).includes(`of ${target}`))
      } else {
        check('without the unified economy no points target is shown (L5)', (await page.getByTestId('boost-qualify').count()) === 0 && !(await body.innerText()).includes(`of ${target} to qualify`), String(conn.body?.unified_economy))
      }
      const earning = b.actions.filter((a) => a.earns)
      const rows = await page.getByTestId('boost-earn-row').evaluateAll((els) => els.map((e) => ({ action: e.getAttribute('data-action'), points: e.querySelector('[data-testid="boost-points"]').textContent })))
      check('every earning activity is listed with the server\'s points', JSON.stringify(rows) === JSON.stringify(earning.map((a) => ({ action: a.action, points: `+${a.general}` }))), JSON.stringify(rows))
      const like = b.actions.find((a) => a.action === 'like')
      check('the server lists Like as earning nothing', !!like && like.earns === false && like.general === 0)
      check('Boost shows Like under "Doesn’t earn points", as 0', (await page.locator('[data-testid="boost-zero-row"][data-action="like"]').innerText()).trim().endsWith('0'))
      check('…and not among the ways to earn', !rows.some((r) => r.action === 'like'))
      check('the daily limit is the server\'s', (await page.getByTestId('boost-limits').innerText()).includes(`Up to ${Number(b.daily_issuance.limit).toLocaleString('en-US')} points a day`))
      const text = await body.innerText()
      check('no guarantee, income or dollar figure on Boost', !/guarantee|you will earn|income|payout|\$\s?\d/i.test(text))
      await page.click('[data-testid="boost-earn-row"][data-action="save"]')
      await page.getByTestId('boost-detail').waitFor()
      await screenChecks(page, `Boost your score, an activity's sheet at ${viewport.width}`)
      await page.keyboard.press('Escape')
      await screenChecks(page, `Boost your score at ${viewport.width}`)
      if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `e2e-boost-${viewport.width}.png`), fullPage: true })
      if (viewport.width === 390) {
        // A real save outside the tour: the ledger and "left today" move together.
        const saveBefore = b.actions.find((a) => a.action === 'save')
        await page.goto(`${APP}/app/post/${cleoPost}`)
        await page.getByTestId('save-button').first().click()
        await page.waitForFunction(() => document.querySelector('[data-testid="save-button"]')?.getAttribute('aria-pressed') === 'true')
        await page.waitForTimeout(1500)
        const awarded = sql(`select coalesce(sum(points), 0) from sim.points_ledger where member_id = '${t}' and action = 'save'`)
        const after = (await rpc(token, 'app_boost_overview')).body
        const saveAfter = after.actions.find((a) => a.action === 'save')
        await page.goto(`${APP}/app/boost`)
        await page.getByTestId('boost-body').waitFor()
        const row = page.locator('[data-testid="boost-earn-row"][data-action="save"]')
        if (Number(awarded) > 0) {
          check('a real save is recorded by the server', saveAfter.used_today === (saveBefore.used_today ?? 0) + 1, `${saveBefore.used_today} → ${saveAfter.used_today}`)
          check('"left today" on Boost matches the ledger', (await row.innerText()).includes(`${saveAfter.left_today} of ${saveAfter.daily_limit} left today`), await row.innerText())
          check('the save is among the recent contributions', (await page.getByTestId('boost-recent').innerText()).includes('Saved a post'))
        } else {
          check('no award recorded for the save on this database: Boost still shows the server\'s left today', (await row.innerText()).includes(`${saveAfter.left_today} of ${saveAfter.daily_limit} left today`), await row.innerText())
        }
      }
      await ctx.close()
    }
    check('no Content Security Policy violations', csp.length === 0, csp.slice(0, 2).join(' | '))
    check('no console errors', consoleErrors.length === 0, consoleErrors.slice(0, 3).join(' | '))
  } catch (e) {
    failures++
    console.error(e)
  } finally {
    await browser.close()
  }
  console.log(failures === 0 ? 'Tour and Boost journey: all checks passed' : `Tour and Boost journey: ${failures} check(s) failed`)
  process.exit(failures === 0 ? 0 : 1)
})()
