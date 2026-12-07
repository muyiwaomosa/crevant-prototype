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

  let emergencyOn = false
  let signalId = null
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

    // SP-ACT-001 R2.8: this journey checks the first points moment itself (e2e/lib/education-moments.cjs).
    await globalThis.educationMoments?.pause(page)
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
    {
      // SP-ACT-001 R2.8: the first points moment, once, in founder decision D12's words (non-modal; closed here).
      const moment = page.getByTestId('education-first-points')
      const shown = await moment.waitFor({ timeout: 8000 }).then(() => true, () => false)
      const text = shown ? await moment.innerText() : ''
      check(
        'Home: the first points moment says points are simulated, have no monetary value and cannot be redeemed',
        shown && /Early access points and earnings are simulated, have no monetary value and cannot be redeemed\./.test(text) &&
          !/will (be )?(convert|redeem|pay)/i.test(text) && (await page.getByRole('dialog').count()) === 0,
        text.replace(/\s+/g, ' ').slice(0, 200),
      )
      if (shown) {
        // Escape from the keyboard: closing the moment from anywhere on the page (and no locator handler involved).
        await page.keyboard.press('Escape')
        await moment.waitFor({ state: 'detached' })
      }
      await globalThis.educationMoments?.resume(page)
    }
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
    check('post page: the first points moment is not shown again', (await page.getByTestId('education-first-points').count()) === 0)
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

    // 5. Earning paused (an emergency control, recorded with the founder as actor): the chip says so, a qualified
    //    read earns nothing and nothing is pending; resuming takes the status away again.
    sql(`select ops.set_loyalty_emergency_until('founder', 'loyalty reading journey: pause earning', true, false, null, null, null)`)
    emergencyOn = true
    check('earning paused: the effective emergency control is on', sql(`select (sim.loyalty_emergency_effective()).earning_paused`) === 't')
    const p3 = newPost(c, words(20, `paused ${RUN}`))
    await page.goto(`${APP}/app`)
    const status = page.locator('[data-testid="score-chip"][data-loyalty="true"] [data-testid="loyalty-earning-status"]')
    check('earning paused: the chip shows the earning status', await status.waitFor({ timeout: 15000 }).then(() => true, () => false))
    check('earning paused: its status is earning_paused', (await status.getAttribute('data-status').catch(() => null)) === 'earning_paused')
    check('earning paused: it is labelled as paused', /paused/i.test(await status.innerText().catch(() => '')), await status.innerText().catch(() => ''))
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'loyalty-earning-paused-390.png') })
    await page.goto(`${APP}/app/post/${p3}`)
    await page.locator('[data-testid="post"]', { hasText: `Loyalty paused ${RUN}` }).first().waitFor({ timeout: 15000 })
    await sleep(9000)
    const t3 = await until(async () => { const t = trace(m, p3); return t.award ? t : null }, 15000) || trace(m, p3)
    check('earning paused: the read qualified', /^qualified:/.test(t3.sessions) && t3.qualified, t3.sessions || 'no session')
    check('earning paused: recorded as not earned (earning_paused), nothing issued', t3.award === 'not_awarded:earning_paused:0+0:loyalty-eb2', t3.award || 'no award')
    check('earning paused: no ledger row for the post', t3.ledger === '0', t3.ledger)
    const b3 = await bal()
    check('earning paused: the balance stays 8 and nothing is pending', Number(b3?.balance) === 8 && Number(b3?.pending) === 0, JSON.stringify(b3).slice(0, 120))
    check('earning paused: no "+4 Connection Points" feedback', (await page.getByText('+4 Connection Points').count()) === 0)
    sql(`select ops.set_loyalty_emergency_until('founder', 'loyalty reading journey: resume earning', false, false, null, null, null)`)
    emergencyOn = false
    await page.goto(`${APP}/app`)
    await page.locator('[data-testid="loyalty-balance"]').waitFor({ timeout: 15000 })
    await sleep(1000)
    check('earning resumed: the chip no longer shows a paused status', (await page.locator('[data-testid="loyalty-earning-status"]').count()) === 0)

    // 6. A held award: the founder records a review signal on C's next post (app_founder_loyalty_signal), M reads
    //    it; the award is pending review, shown apart on the chip and never in the balance. The founder then
    //    releases the hold and the points join the balance.
    // The launch founder (the only account that may hold the founder cohort): the one earlier journeys set, given
    // this journey's password (local test database only), else a new one set here.
    let fEmail
    const launchFounder = sql("select coalesce(founder_user_id::text, '') from ops.member_launch_settings")
    if (launchFounder) {
      fEmail = sql(`select email from auth.users where id = '${launchFounder}'`)
      const r = await fetch(`${API}/auth/v1/admin/users/${launchFounder}`, { method: 'PUT', headers: adminHeaders, body: JSON.stringify({ password: PASSWORD }) })
      if (!r.ok) throw new Error('could not set the founder password')
      sql(`select ops.grant_member_access('${launchFounder}', 'founder', 'loyalty-reading-journey')`)
    } else {
      fEmail = `loy-f-${RUN}@example.test`
      const f = await createMember(fEmail, `loyf${RUN}`, 'Fern Founder')
      sql(`select ops.set_launch_founder('loyalty-reading-journey', '${f}', 'SET THE LAUNCH FOUNDER')`)
      sql(`select ops.grant_member_access('${f}', 'founder', 'loyalty-reading-journey')`)
    }
    const fTok = await fetch(`${API}/auth/v1/token?grant_type=password`, { method: 'POST', headers: { apikey: PUB, 'Content-Type': 'application/json' }, body: JSON.stringify({ email: fEmail, password: PASSWORD }) })
    const fToken = (await fTok.json()).access_token
    const p4 = newPost(c, words(20, `held ${RUN}`))
    const sig = await rpc(fToken, 'app_founder_loyalty_signal', { p_kind: 'other', p_member: null, p_creator: null, p_post: p4, p_note: 'loyalty reading journey: hold this post for review' })
    check('held: the founder records a review signal on the post', sig.status === 200 && Number(sig.body) > 0, sig.text.slice(0, 120))
    signalId = Number(sig.body) || null
    await page.goto(`${APP}/app/post/${p4}`)
    await page.locator('[data-testid="post"]', { hasText: `Loyalty held ${RUN}` }).first().waitFor({ timeout: 15000 })
    await sleep(9000)
    const t4 = await until(async () => { const t = trace(m, p4); return t.award ? t : null }, 15000) || trace(m, p4)
    check('held: the read qualified', /^qualified:/.test(t4.sessions) && t4.qualified, t4.sessions || 'no session')
    check('held: the award is pending review, base 4', t4.award === 'pending_review:pending_review:4+0:loyalty-eb2', t4.award || 'no award')
    check('held: the award state is pending_review', sql(`select sim.loyalty_award_state(id) from sim.loyalty_awards where member_id = '${m}' and post_id = '${p4}'`) === 'pending_review')
    const b4 = await bal()
    check('held: the balance stays 8 and 4 are pending, apart', Number(b4?.balance) === 8 && Number(b4?.pending) === 4, JSON.stringify(b4).slice(0, 120))
    await page.goto(`${APP}/app`)
    const pend = page.locator('[data-testid="score-chip"][data-loyalty="true"] [data-testid="loyalty-pending"]')
    check('held: the chip shows the pending points on their own line', await pend.waitFor({ timeout: 15000 }).then(() => true, () => false))
    check('held: the pending line names the 4 points', /\b4\b/.test(await pend.innerText().catch(() => '')), await pend.innerText().catch(() => ''))
    const shownHeld = await until(async () => ((await page.locator('[data-testid="loyalty-balance"]').getAttribute('data-value').catch(() => null)) === '8' ? '8' : null), 8000)
    check('held: the chip balance stays 8 (pending not included)', shownHeld === '8', String(shownHeld))
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'loyalty-pending-390.png') })
    const awardId = Number(sql(`select id from sim.loyalty_awards where member_id = '${m}' and post_id = '${p4}'`))
    const rel = await rpc(fToken, 'app_founder_loyalty_resolve_hold', { p_award: awardId, p_decision: 'release', p_reason: 'loyalty reading journey: reviewed, release' })
    check('held: the founder releases the hold', rel.status === 200, rel.text.slice(0, 160))
    const clr = await rpc(fToken, 'app_founder_loyalty_resolve_signal', { p_signal: signalId, p_outcome: 'cleared', p_reason: 'loyalty reading journey: cleared' })
    check('held: the founder clears the signal', clr.status === 200 || clr.status === 204, clr.text.slice(0, 160))
    signalId = null
    const b5 = await bal()
    check('released: the balance is 12 and nothing is pending', Number(b5?.balance) === 12 && Number(b5?.pending) === 0, JSON.stringify(b5).slice(0, 120))
    await page.goto(`${APP}/app`)
    const shownRel = await until(async () => ((await page.locator('[data-testid="loyalty-balance"]').getAttribute('data-value').catch(() => null)) === '12' ? '12' : null), 15000)
    check('released: the chip shows 12 and no pending line', shownRel === '12' && (await page.locator('[data-testid="loyalty-pending"]').count()) === 0, String(shownRel))
    await ctx.close()
  } finally {
    await browser.close()
    // Put the database back for later journeys.
    if (emergencyOn) sql(`select ops.set_loyalty_emergency_until('founder', 'loyalty reading journey: resume earning', false, false, null, null, null)`)
    if (signalId) sql(`insert into sim.loyalty_signal_resolutions (signal_id, outcome, reason, resolved_by) values (${signalId}, 'cleared', 'loyalty reading journey: cleared', 'loyalty-reading-journey') on conflict (signal_id) do nothing`)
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
