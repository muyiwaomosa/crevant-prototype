// SP-MVP-EXT-001 loyalty acceptance (20270106000000, 20270110000000, 20270113000000, 20270116000000) in a real
// browser against a LOCAL Supabase with real Auth: the member journey the founder tests on staging, end to end.
//
//  Set up exactly as staging is activated (staging-loyalty-activate.sql): reading_sessions on, loyalty-eb2 in
//  force, clique_loyalty on (its trigger records the legacy handover). Creator C; member M follows C and joins C's
//  Clique; then C publishes new posts.
//
//  1. Home feed: M reads C's new post on Home (on screen, active) for its reading time. Traced at every step: the
//     server-issued reading session, its outcome, the qualification, the loyalty award (issued, base 4, EB2), the
//     ledger row, the one balance (app_points_balance). On screen, without a reload: the "+4 Connection Points"
//     toast, the card's confirmed line, and the Connection Points chip showing the server's balance.
//  2. The post's own page: M opens C's second new post and stays; the same chain, and My Split shows the server's
//     balance and the activity entry.
//  3. Engagement earns nothing: M likes and saves; no legacy ledger row, no loyalty change (the handover).
//  4. A post published before M joined the Clique earns nothing (posted_before_clique), and the card says why.
//  At the end the database is put back: clique_loyalty and reading_sessions off, the legacy handover undone with
//  its phrase, loyalty-v0 in force, so later journeys see legacy rewards as before.
// Every screen: no CSP violations, no console errors. Run by scripts/e2e/auth-journey.sh (last).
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
const PASSWORD = 'Loyalty-Reading-Journey-42-pass'
let failures = 0
const check = (name, ok, detail = '') => {
  if (!ok) failures++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`)
}
const sql = (q) => execFileSync('psql', [DB, '-v', 'ON_ERROR_STOP=1', '-qAt', '-c', q]).toString().trim()
const adminHeaders = { apikey: SERVICE, Authorization: `Bearer ${SERVICE}`, 'Content-Type': 'application/json' }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
async function until(fn, ms = 20000) {
  const end = Date.now() + ms
  for (;;) {
    const v = await fn()
    if (v || Date.now() > end) return v
    await sleep(500)
  }
}

async function createMember(email, username, displayName) {
  const r = await fetch(`${API}/auth/v1/admin/users`, { method: 'POST', headers: adminHeaders, body: JSON.stringify({ email, password: PASSWORD, email_confirm: true }) })
  const body = await r.json()
  if (!r.ok) throw new Error(`could not create ${email}: ${JSON.stringify(body)}`)
  sql(`select ops.grant_member_access('${body.id}', 'tester', 'loyalty-reading-journey')`)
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
  await page.waitForURL(`${APP}/app`).catch(async (e) => {
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'loyalty-signin-stuck.png') })
    console.log('csp:', csp.slice(0, 3).join(' | '), 'console:', consoleErrors.slice(0, 3).join(' | '))
    throw new Error(`sign-in stopped at ${page.url()}: ${(await page.locator('body').innerText()).slice(0, 300)}`)
  })
  const skip = page.getByRole('button', { name: 'Skip the rest' })
  const home = page.getByRole('heading', { name: 'Home' })
  await Promise.race([skip.waitFor(), home.waitFor()])
  if (await skip.isVisible().catch(() => false)) {
    await skip.click()
    await page.getByRole('button', { name: 'Go to my feed' }).click()
  }
  await home.waitFor()
}

// Active use of the page: small scrolls and taps, as a member reading does.
async function beActive(page, seconds) {
  for (let i = 0; i < seconds * 2; i++) {
    await page.mouse.move(120 + (i % 5), 400)
    await page.mouse.wheel(0, i % 2 ? 1 : -1)
    await sleep(500)
  }
}

const words = (n, tag) => Array.from({ length: n }, (_, i) => (i === 0 ? `Loyalty ${tag}` : `word${i}`)).join(' ')
const newPost = (creator, body, ago = '0 seconds') =>
  sql(`insert into social.posts (author_id, body, created_at) values ('${creator}', '${body}', now() - interval '${ago}') returning id`)

const trace = (m, post) => ({
  sessions: sql(`select coalesce(string_agg(coalesce(outcome, 'open') || ':' || visible_ms || '/' || required_ms, ','), '') from sim.reading_sessions where member_id = '${m}' and post_id = '${post}'`),
  qualified: sql(`select count(*) from sim.reading_qualifications where member_id = '${m}' and post_id = '${post}'`) === '1',
  award: sql(`select coalesce(outcome || ':' || coalesce(reason, '-') || ':' || base_points || '+' || bonus_points || ':' || config_version, '') from sim.loyalty_awards where member_id = '${m}' and post_id = '${post}'`),
  ledger: sql(`select coalesce(sum(points), 0) from sim.loyalty_ledger where member_id = '${m}' and post_id = '${post}'`),
})

;(async () => {
  const c = await createMember(`loy-c-${RUN}@example.test`, `loyc${RUN}`, 'Cora Creator')
  const m = await createMember(`loy-m-${RUN}@example.test`, `loym${RUN}`, 'Milo Member')
  // A post C published before M joined the Clique (never earns), then M follows C and joins C's Clique.
  const before = newPost(c, words(20, 'before'), '10 minutes')
  sql(`insert into social.follows (follower_id, creator_id, followed_at) values ('${m}', '${c}', now() - interval '5 minutes')`)
  sql(`insert into social.clique_members (fan_id, creator_id, added_at) values ('${m}', '${c}', now() - interval '5 minutes')`)
  // Activated exactly as staging-loyalty-activate.sql does.
  sql(`update ops.feature_switches set enabled = true, updated_at = now(), updated_by = 'loyalty-reading-journey' where feature = 'reading_sessions'`)
  sql(`select ops.set_loyalty_candidate_in_force('founder', 'loyalty reading journey', 'PUT loyalty-eb2 IN FORCE')`)
  sql(`update ops.feature_switches set enabled = true, updated_at = now(), updated_by = 'loyalty-reading-journey' where feature = 'clique_loyalty'`)
  check('activated as on staging: both switches on, loyalty-eb2 in force, the handover recorded',
    sql(`select ops.feature_on('reading_sessions') and ops.feature_on('clique_loyalty') and sim.legacy_content_retired() and (select config_version from sim.loyalty_settings) = 'loyalty-eb2'`) === 't')
  // C's new posts, after M joined.
  const p1 = newPost(c, words(20, `home ${RUN}`))

  const browser = await chromium.launch({ args: ['--disable-features=LocalNetworkAccessChecks,BlockInsecurePrivateNetworkRequests,PrivateNetworkAccessSendPreflights'] })
  try {
    const ctx = await newContext(browser)
    const page = await ctx.newPage()
    await signIn(page, `loy-m-${RUN}@example.test`)
    const token = await tokenOf(page)
    const bal = async () => (await rpc(token, 'app_points_balance')).body
    const b0 = await bal()
    check('the one balance starts at 0, available', b0 && b0.available !== false && Number(b0.balance) === 0, JSON.stringify(b0).slice(0, 160))
    const chip = page.locator('[data-testid="score-chip"][data-loyalty="true"]')
    await chip.waitFor({ timeout: 15000 })
    check('the Connection Points chip is the loyalty one', await chip.isVisible())

    // 1. Home: read C's new post on screen.
    const card = page.locator('[data-testid="post"]', { hasText: `Loyalty home ${RUN}` }).first()
    await card.waitFor({ timeout: 15000 })
    await card.scrollIntoViewIfNeeded()
    await beActive(page, 10)
    const t1 = await until(async () => { const t = trace(m, p1); return t.award ? t : null }, 15000) || trace(m, p1)
    check('Home: a reading session was issued and qualified', /^qualified:/.test(t1.sessions), t1.sessions || 'no session')
    check('Home: the server recorded one qualification', t1.qualified)
    check('Home: the award was issued, base 4, under loyalty-eb2', t1.award === 'issued:-:4+0:loyalty-eb2', t1.award || 'no award')
    check('Home: the loyalty ledger holds 4 for the post', t1.ledger === '4', t1.ledger)
    const b1 = await bal()
    check('Home: the one balance is 4 (confirmed)', Number(b1?.balance) === 4 && Number(b1?.pending) === 0, JSON.stringify(b1).slice(0, 120))
    const toast = page.getByText('+4 Connection Points', { exact: false })
    check('Home: the "+4 Connection Points" feedback appears at once', await toast.first().waitFor({ timeout: 8000 }).then(() => true, () => false))
    const line = card.locator('[data-testid="loyalty-card-line"]')
    check('Home: the card says the points are confirmed', await line.waitFor({ timeout: 8000 }).then(async () => (await line.getAttribute('data-tone')) === 'confirmed', () => false))
    const chipValue = await until(async () => {
      const v = await page.locator('[data-testid="loyalty-balance"]').getAttribute('data-value').catch(() => null)
      return v === '4' ? v : null
    }, 8000)
    check('Home: the chip shows the server balance (4) without a reload', chipValue === '4', String(chipValue))
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'loyalty-reading-home-390.png') })

    // 2. The post's own page: open it and stay.
    // C publishes again; M opens that post on its own page.
    const p2 = newPost(c, words(20, `page ${RUN}`))
    await page.goto(`${APP}/app/post/${p2}`)
    await page.locator('[data-testid="post"]', { hasText: `Loyalty page ${RUN}` }).first().waitFor({ timeout: 15000 })
    await sleep(9000)
    const t2 = await until(async () => { const t = trace(m, p2); return t.award ? t : null }, 15000) || trace(m, p2)
    check('post page: qualified and issued, base 4', /^qualified:/.test(t2.sessions) && t2.award === 'issued:-:4+0:loyalty-eb2', `${t2.sessions} ${t2.award}`)
    const b2 = await bal()
    check('post page: the one balance is 8', Number(b2?.balance) === 8, String(b2?.balance))
    check('post page: the "+4 Connection Points" feedback appears', await page.getByText('+4 Connection Points').first().waitFor({ timeout: 8000 }).then(() => true, () => false))
    await page.goto(`${APP}/app/split`)
    const total = page.locator('[data-testid="split-points-hero"][data-loyalty="true"] [data-testid="split-connection-total"]')
    await total.waitFor({ timeout: 15000 })
    const shown = await until(async () => ((await total.getAttribute('data-value')) === '8' ? '8' : null), 8000)
    check('My Split: the hero shows the server balance (8)', shown === '8', String(await total.getAttribute('data-value')))
    const act = await page.locator('main').innerText()
    check('My Split: the activity lists the two awards', (act.match(/\+4/g) || []).length >= 2, act.slice(0, 200).replace(/\s+/g, ' '))
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'loyalty-reading-split-390.png'), fullPage: true })

    // 3. Engagement earns nothing after the handover.
    const legacyBefore = sql(`select count(*) from sim.points_ledger where member_id = '${m}'`)
    sql(`insert into social.likes (user_id, post_id) values ('${m}', '${p1}')`)
    sql(`insert into social.saves (member_id, post_id) values ('${m}', '${p1}')`)
    check('a like and a save earn nothing (no legacy row)', sql(`select count(*) from sim.points_ledger where member_id = '${m}'`) === legacyBefore)
    check('…and the balance stays 8', Number((await bal())?.balance) === 8)

    // 4. A post published before M joined the Clique earns nothing, and says why.
    await page.goto(`${APP}/app/post/${before}`)
    await page.locator('[data-testid="post"]', { hasText: 'Loyalty before' }).first().waitFor({ timeout: 15000 })
    await sleep(9000)
    const t0 = trace(m, before)
    check('posted before joining: qualified but not awarded (posted_before_clique)', /^not_awarded:posted_before_clique:/.test(t0.award), t0.award || 'no award')
    check('…the balance stays 8', Number((await bal())?.balance) === 8)
    await ctx.close()
  } finally {
    await browser.close()
    // Put the database back for later journeys.
    sql(`update ops.feature_switches set enabled = false, updated_at = now(), updated_by = 'loyalty-reading-journey' where feature in ('clique_loyalty', 'reading_sessions')`)
    sql(`select ops.restore_legacy_content_awards('founder', 'loyalty reading journey: restore for later journeys', 'RESTORE LEGACY CONTENT AWARDS')`)
    sql(`select ops.set_loyalty_fallback_in_force('founder', 'loyalty reading journey: back to the fallback')`)
  }
  check('no Content Security Policy violations', csp.length === 0, csp.slice(0, 2).join(' | '))
  check('no console errors', consoleErrors.length === 0, consoleErrors.slice(0, 2).join(' | '))
  console.log(failures ? `\nLoyalty reading journey: ${failures} check(s) failed` : '\nLoyalty reading journey: all checks passed')
  process.exit(failures ? 1 : 0)
})().catch((e) => {
  console.error(e)
  process.exit(1)
})
