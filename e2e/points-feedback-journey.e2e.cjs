// SP-UX-002 UX-41: real-time Connection Points feedback in a real browser
// against a LOCAL Supabase (fresh reset) with real Auth and the production
// security headers. Rewards are switched on locally with the founder's
// app_founder_set_rewards(false) and put back as they were at the end.
//
//  1. Save, a meaningful comment, a repost and a video watch-through each
//     show "+X" beside the action, X being exactly the ledger row's points;
//     the Score chip counts to the server's score and "this session" adds up.
//  2. A Clique creator (the clique row backdated past 24 hours, locally):
//     Save shows "+10 CP", the ledger's ×5 amount.
//  3. A like shows its normal confirmation and nothing about points.
//  4. A reload and a new sign-in keep the confirmed balance; My Split and
//     Boost your score show the same balance as the chip.
//  5. Paused: the paused wording, no CP indicator, and a save records and
//     shows nothing.
// WCAG 2.2 AA and no sideways scrolling on the key screens; no CSP violations.
// Nothing is faked: the video is a real file in the private post-videos bucket,
// its signed link comes from the real post-media function in the Edge runtime,
// and every award is the server's. Run by scripts/e2e/auth-journey.sh (CI,
// Browser job) or scripts/e2e/points-feedback-journey.sh.
// Fixture: e2e/fixtures/video/vp8-12s-test-pattern.webm (a 12 s VP8 test
// pattern; the open-source Chromium plays WebM, not H.264).
const { chromium } = require('playwright')
const { execFileSync } = require('node:child_process')
const { readFileSync, mkdirSync } = require('node:fs')
const path = require('node:path')

const env = (k) => {
  const v = process.env[k]
  if (!v) throw new Error(`Missing ${k}; run through scripts/e2e/points-feedback-journey.sh`)
  return v
}
const APP = env('APP_URL')
const API = env('API_URL')
const DB = env('DB_URL')
const SERVICE = env('SERVICE_ROLE_KEY')
const PUB = env('PUBLISHABLE_KEY')
if (!/^http:\/\/(127\.0\.0\.1|localhost):/.test(API)) throw new Error('Refusing: not a local Supabase')
const SHOTS = process.env.SCREENSHOT_DIR || null
if (SHOTS) mkdirSync(SHOTS, { recursive: true })

const vercel = JSON.parse(readFileSync(path.join(__dirname, '..', 'vercel.json'), 'utf8'))
const SECURITY_HEADERS = Object.fromEntries(
  vercel.headers.find((h) => h.source === '/(.*)').headers.map((h) => [h.key.toLowerCase(), h.value.replace(/https:\/\/[a-z0-9]+\.supabase\.co/g, API)]),
)
const RUN = String(Date.now()).slice(-7)
const PASSWORD = 'Points-Feedback-Journey-42-pass'
const PAUSED_CHIP = 'Points are paused right now. Your activity still counts as engagement, but no points are being recorded.'
const PAUSED_PAGE = "Connection Points are paused. Nothing is being added to your score while they're paused."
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
async function screenChecks(page, label) {
  const v = await axe(page)
  check(`${label} has no WCAG 2.2 AA violations`, v.length === 0, v.join(', '))
  const before = page.viewportSize()
  for (const width of [360, 1440]) {
    await page.setViewportSize({ width, height: 860 })
    const sideways = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    check(`at ${width}px, ${label} has no sideways scrolling`, sideways <= 0, `${sideways}px`)
  }
  if (before) await page.setViewportSize(before)
}

async function createMember(email, username, displayName) {
  const r = await fetch(`${API}/auth/v1/admin/users`, { method: 'POST', headers: adminHeaders, body: JSON.stringify({ email, password: PASSWORD, email_confirm: true }) })
  const body = await r.json()
  if (!r.ok) throw new Error(`could not create ${email}: ${JSON.stringify(body)}`)
  sql(`select ops.grant_member_access('${body.id}', 'tester', 'points-feedback-journey')`)
  sql(`update public.profiles set username = '${username}', display_name = '${displayName}' where id = '${body.id}'`)
  return body.id
}
// The founder: the launch founder if one is already pinned in this database, otherwise a new account pinned now.
async function founderAccount() {
  let id = sql("select coalesce(founder_user_id::text, '') from ops.member_launch_settings")
  let email
  if (!id) {
    email = `pf-f-${RUN}@example.test`
    id = await createMember(email, `pff${RUN}`, 'Fay Founder')
    sql(`select ops.set_launch_founder('points-feedback-journey', '${id}', 'SET THE LAUNCH FOUNDER')`)
  } else {
    email = sql(`select email from auth.users where id = '${id}'`)
    // Local test database only: give the existing founder this journey's password.
    const r = await fetch(`${API}/auth/v1/admin/users/${id}`, { method: 'PUT', headers: adminHeaders, body: JSON.stringify({ password: PASSWORD }) })
    if (!r.ok) throw new Error('could not set the founder password')
  }
  sql(`select ops.grant_member_access('${id}', 'founder', 'points-feedback-journey')`)
  sql(`insert into social.profile_details (user_id, onboarded_at) values ('${id}', now()) on conflict (user_id) do nothing`)
  return { id, email }
}
async function tokenFor(email) {
  const r = await fetch(`${API}/auth/v1/token?grant_type=password`, { method: 'POST', headers: { apikey: PUB, 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: PASSWORD }) })
  return (await r.json()).access_token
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

// The 12 s video for the video post, stored for real in the private bucket at the post's path (as the post-media
// function stores a checked upload). The bucket accepts video/mp4 only; Chromium reads the container itself.
const VIDEO = readFileSync(path.join(__dirname, 'fixtures', 'video', 'vp8-12s-test-pattern.webm'))
async function storeVideo(objectPath) {
  const r = await fetch(`${API}/storage/v1/object/post-videos/${objectPath}`, {
    method: 'POST',
    headers: { apikey: SERVICE, Authorization: `Bearer ${SERVICE}`, 'Content-Type': 'video/mp4', 'x-upsert': 'true' },
    body: VIDEO,
  })
  if (!r.ok) throw new Error(`could not store the video: ${r.status} ${await r.text()}`)
}

const csp = []
const consoleErrors = []
async function newContext(browser) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'no-preference', hasTouch: true })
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

const card = (page, text) => page.locator('[data-testid="post"]', { hasText: text }).first()
const chip = async (page) => Number(await page.getByTestId('connection-score').getAttribute('data-value'))
const ledger = (member, post, action) => sql(`select coalesce(string_agg(points::text, ',' order by id), '') from sim.points_ledger where member_id = '${member}' and post_id = '${post}' and action = '${action}'`)
const ledgerCount = (member) => Number(sql(`select count(*) from sim.points_ledger where member_id = '${member}'`))
async function serverScore(token) {
  const r = await rpc(token, 'app_connection_progress')
  return Number(r.body.score)
}
async function scrollTo(locator) {
  await locator.evaluate((el) => window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 90))
}

;(async () => {
  const browser = await chromium.launch({
    args: ['--disable-features=LocalNetworkAccessChecks,BlockInsecurePrivateNetworkRequests,PrivateNetworkAccessSendPreflights', '--autoplay-policy=no-user-gesture-required'],
  })
  const wasPaused = sql('select paused from sim.reward_settings where id') === 't'
  // Video playback on for the journey (its own switch), put back as it was at the end.
  const playbackWas = sql("select enabled from ops.feature_switches where feature = 'video_playback'") === 't'
  sql("update ops.feature_switches set enabled = true, updated_at = now(), updated_by = 'points-feedback-journey' where feature = 'video_playback'")
  let founderToken = null
  try {
    const email = (k) => `pf-${k}-${RUN}@example.test`
    const m = await createMember(email('m'), `pfm${RUN}`, 'Mina Member')
    const c = await createMember(email('c'), `pfc${RUN}`, 'Cleo Creator')
    const q = await createMember(email('q'), `pfq${RUN}`, 'Quinn Clique')
    const f = await founderAccount()
    founderToken = await tokenFor(f.email)
    // Locally only: rewards on, through the founder's own function.
    const unpause = await rpc(founderToken, 'app_founder_set_rewards', { p_paused: false })
    check('the founder switches rewards on locally (app_founder_set_rewards(false))', unpause.status === 204 || unpause.status === 200, unpause.text)
    const tM = await tokenFor(email('m'))
    const tC = await tokenFor(email('c'))
    const tQ = await tokenFor(email('q'))
    const body = (s) => `${s} (${RUN})`
    const make = async (token, text) => (await rpc(token, 'app_create_post', { p_body: body(text) })).body
    const pSave = await make(tC, 'A slow morning by the harbour')
    const pComment = await make(tC, 'What do you cook when it rains')
    const pRepost = await make(tC, 'Three habits that stuck this year')
    const pLike = await make(tC, 'Small win: the plant survived')
    const pPaused = await make(tC, 'One more thought on rest days')
    const pClique = await make(tQ, 'Clique notes from the studio')
    // The video post: a stored 12 s video, recorded as the post-media function records a checked upload.
    const upload = sql(`select gen_random_uuid()`)
    const vPath = `${c}/${upload}.mp4`
    await storeVideo(vPath)
    sql(`insert into social.media_uploads (id, user_id, kind, purpose, full_path, feed_path, status, width, height, full_bytes, declared_bytes, duration_ms, codec, stored_at, finished_at)
         values ('${upload}', '${c}', 'video', 'post', '${vPath}', '${c}/${upload}-poster.jpg', 'published', 320, 180, ${VIDEO.length}, ${VIDEO.length}, 12000, 'avc1', now(), now())`)
    const pVideo = sql(`insert into social.posts (author_id, body, media_kind) values ('${c}', '${body('Twelve seconds of test pattern')}', 'video') returning id`).split('\n')[0]
    sql(`insert into social.post_media (post_id, upload_id, kind, description) values ('${pVideo}', '${upload}', 'video', 'A colour test pattern')`)
    await rpc(tM, 'app_follow', { p_creator: c })
    await rpc(tM, 'app_follow', { p_creator: q })
    // The Clique, added more than 24 hours ago (backdated locally), so its ×5 applies.
    // (Clique history is append-only, so the row is written with its earlier time rather than rewritten.)
    sql(`insert into social.clique_members (fan_id, creator_id, added_at) values ('${m}', '${q}', now() - interval '25 hours')`)

    const ctx = await newContext(browser)
    const page = await ctx.newPage()
    await signIn(page, email('m'))
    await page.getByTestId('connection-card').waitFor()
    await card(page, 'A slow morning').waitFor()
    await page.waitForTimeout(1500)
    const start = await chip(page)
    check('the chip starts at the server score', start === (await serverScore(tM)), `${start}`)
    let session = 0

    // 1. Save: "+X CP" beside the button, X from the ledger.
    {
      const k = card(page, 'A slow morning')
      await scrollTo(k)
      await k.getByRole('button', { name: 'Save', exact: true }).click()
      const float = k.getByTestId('cp-float')
      await float.waitFor({ timeout: 8000 })
      const text = await float.textContent()
      const row = ledger(m, pSave, 'save')
      check('Save: the float is the ledger row\'s amount', row !== '' && text === `+${row} CP`, `${text} vs ledger ${row}`)
      session += Number(row)
      await page.waitForFunction((n) => Number(document.querySelector('[data-testid="connection-score"]')?.getAttribute('data-value')) === n, start + session, { timeout: 8000 })
      check('Save: the chip moves to the server score without a refresh', (await chip(page)) === (await serverScore(tM)))
      check('Save: "this session" shows it', (await page.getByTestId('points-session').innerText()).includes(`+${session} this session`))
      if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'ux41-e2e-save-390.png') })
    }
    // A meaningful comment: its confirmation is the ledger amount.
    {
      const k = card(page, 'What do you cook')
      await scrollTo(k)
      await k.getByRole('button', { name: /^Comment/ }).first().click()
      await k.getByLabel('Reply to Cleo Creator').fill('Lentil soup with lots of lemon, every single time it rains here.')
      await k.getByRole('button', { name: 'Post', exact: true }).click()
      const confirmed = k.getByTestId('comment-confirmed')
      await confirmed.waitFor({ timeout: 8000 })
      const row = ledger(m, pComment, 'meaningful_comment')
      check('Comment: the confirmation is the ledger row\'s amount', row !== '' && (await confirmed.innerText()).trim() === `+${row} Connection Points`, `${await confirmed.innerText()} vs ledger ${row}`)
      session += Number(row)
    }
    // Repost.
    {
      const k = card(page, 'Three habits')
      await scrollTo(k)
      await k.getByTestId('repost-action').click()
      const float = k.getByTestId('cp-float')
      await float.waitFor({ timeout: 8000 })
      const row = ledger(m, pRepost, 'repost')
      check('Repost: the float is the ledger row\'s amount', row !== '' && (await float.textContent()) === `+${row} CP`, `${await float.textContent()} vs ledger ${row}`)
      session += Number(row)
    }
    // Video watch-through (90% of 12 s, at normal speed).
    {
      const k = card(page, 'Twelve seconds')
      await scrollTo(k)
      const player = k.getByTestId('post-video-player')
      await player.waitFor({ timeout: 10000 })
      await player.evaluate(async (v) => {
        v.muted = true
        await new Promise((r) => (v.readyState >= 1 ? r() : (v.addEventListener('loadedmetadata', r, { once: true }), v.load())))
        await v.play()
      })
      const float = k.getByTestId('cp-float')
      await float.waitFor({ timeout: 30000 })
      check('Video: it played from a signed link to the private bucket (the real post-media function)', /\/storage\/v1\/object\/sign\/post-videos\/.+token=/.test(await player.evaluate((v) => v.currentSrc || v.src)))
      const row = ledger(m, pVideo, 'video_completion')
      check('Video: the float is the ledger row\'s amount', row !== '' && (await float.textContent()) === `+${row} CP`, `${await float.textContent()} vs ledger ${row}`)
      session += Number(row)
    }
    // 2. The Clique creator: ×5.
    {
      const k = card(page, 'Clique notes')
      await scrollTo(k)
      await k.getByRole('button', { name: 'Save', exact: true }).click()
      const float = k.getByTestId('cp-float')
      await float.waitFor({ timeout: 8000 })
      const row = ledger(m, pClique, 'save')
      check('Clique ×5: Save shows "+10 CP", the ledger amount', row === '10' && (await float.textContent()) === '+10 CP', `${await float.textContent()} vs ledger ${row}`)
      session += Number(row)
    }
    await page.waitForFunction((n) => Number(document.querySelector('[data-testid="connection-score"]')?.getAttribute('data-value')) === n, start + session, { timeout: 8000 }).catch(() => null)
    const score = await serverScore(tM)
    check('after every action the chip equals the server score', (await chip(page)) === score && score === start + session, `chip ${await chip(page)}, server ${score}, expected ${start + session}`)
    check('"this session" is the sum of the ledger amounts', (await page.getByTestId('points-session').innerText()).includes(`+${session} this session`), await page.getByTestId('points-session').innerText())
    // 3. A like: its normal confirmation, nothing about points.
    {
      const rows = ledgerCount(m)
      const k = card(page, 'Small win')
      await scrollTo(k)
      await k.getByRole('button', { name: /^Like/ }).click()
      await k.getByRole('button', { name: /^Unlike/ }).waitFor()
      await page.waitForTimeout(2000)
      check('a like shows no float and records no points', (await k.getByTestId('cp-float').count()) === 0 && ledgerCount(m) === rows && (await chip(page)) === score)
    }
    await page.evaluate(() => window.scrollTo(0, 0))
    await screenChecks(page, 'Home after the awards')
    // 4. Reload and a new sign-in keep the balance; My Split and Boost show the same.
    await page.reload()
    await page.getByTestId('connection-card').waitFor()
    await page.waitForTimeout(1000)
    check('a reload keeps the confirmed balance', (await chip(page)) === score, `${await chip(page)}`)
    await page.goto(`${APP}/app/split`)
    const total = page.getByTestId('split-connection-total').first()
    await total.waitFor()
    check('My Split shows the chip\'s balance', Number(await total.getAttribute('data-value')) === score, await total.getAttribute('data-value'))
    await screenChecks(page, 'My Split')
    await page.goto(`${APP}/app/boost`)
    const boost = page.getByTestId('boost-score')
    await boost.waitFor()
    check('Boost your score shows the chip\'s balance', Number(await boost.getAttribute('data-value')) === score, await boost.getAttribute('data-value'))
    await screenChecks(page, 'Boost your score')
    await ctx.close()
    {
      const ctx2 = await newContext(browser)
      const p2 = await ctx2.newPage()
      await signIn(p2, email('m'))
      await p2.getByTestId('connection-card').waitFor()
      await p2.waitForTimeout(1000)
      check('a new sign-in shows the same balance, and the session counter starts again', (await chip(p2)) === score && (await p2.getByTestId('points-session').count()) === 0, `${await chip(p2)}`)
      await ctx2.close()
    }
    // 5. Paused.
    {
      const pause = await rpc(founderToken, 'app_founder_set_rewards', { p_paused: true })
      check('the founder pauses rewards', pause.status === 204 || pause.status === 200, pause.text)
      const ctx3 = await newContext(browser)
      const p3 = await ctx3.newPage()
      await signIn(p3, email('m'))
      const paused = p3.getByTestId('connection-paused')
      await paused.waitFor()
      check('paused: the chip says so, in the approved words', (await paused.innerText()).includes('Points are paused right now') && (await paused.locator('.sr-only').textContent()) === PAUSED_CHIP)
      check('paused: no today or pending indicator', (await p3.getByTestId('connection-today-chip').count()) === 0 && (await p3.getByTestId('points-pending').count()) === 0)
      const rows = ledgerCount(m)
      const k = card(p3, 'One more thought')
      await scrollTo(k)
      await k.getByRole('button', { name: 'Save', exact: true }).click()
      await k.getByRole('button', { name: 'Saved (tap to remove)' }).waitFor()
      await p3.waitForTimeout(2000)
      check('paused: a save shows no award and records none', (await p3.getByTestId('cp-float').count()) === 0 && (await p3.getByTestId('recognition').count()) === 0 && ledgerCount(m) === rows)
      await p3.evaluate(() => window.scrollTo(0, 0))
      await screenChecks(p3, 'Home while paused')
      await p3.goto(`${APP}/app/split`)
      await p3.getByTestId('points-paused').waitFor()
      check('paused: My Split says so', (await p3.getByTestId('points-paused').innerText()).trim() === PAUSED_PAGE)
      await p3.goto(`${APP}/app/boost`)
      await p3.getByTestId('boost-hero-paused').waitFor()
      check('paused: Boost says so', (await p3.getByTestId('boost-hero-paused').innerText()).trim() === PAUSED_PAGE)
      await screenChecks(p3, 'Boost while paused')
      await ctx3.close()
    }
    check('no Content Security Policy violations', csp.length === 0, csp.slice(0, 3).join(' | '))
    check('no console errors', consoleErrors.length === 0, consoleErrors.slice(0, 3).join(' | '))
  } catch (e) {
    failures++
    console.log(`FAIL  the journey stopped: ${e && e.stack ? e.stack.split('\n').slice(0, 3).join(' ') : e}`)
  } finally {
    // Put rewards back as they were.
    if (founderToken) await rpc(founderToken, 'app_founder_set_rewards', { p_paused: wasPaused }).catch(() => null)
    sql(`update ops.feature_switches set enabled = ${playbackWas}, updated_at = now(), updated_by = 'points-feedback-journey' where feature = 'video_playback'`)
    await browser.close()
  }
  if (failures > 0) {
    console.log(`${failures} failure(s)`)
    process.exit(1)
  }
  console.log('Points feedback journey passed')
})()
