// SP-UX-001 baseline (20261231400000) in a real browser against a LOCAL
// Supabase with real Auth and the production security headers: the parts of
// migration M the other journeys don't reach.
//
//  1. Progressive Discovery (UX-11): For you shows the server's tiers in
//     order, the posts outside the member's interests under the labelled
//     divider, each post where the server's tier puts it.
//  2. The real empty reason: a member who follows everyone sees the
//     server's reason ("follows_everyone") in the approved words, with a way
//     to Home, and no posts.
//  3. Aggregate post insights (UX-06): on the author's own card only;
//     nothing below 5 unique viewers; exact figures from 5; refused to
//     anyone else; no member id in any response.
// Every screen: WCAG 2.2 AA, 320 and 390 px, no CSP violations, no console errors.
// Run by scripts/e2e/auth-journey.sh.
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

const vercel = JSON.parse(readFileSync(path.join(__dirname, '..', 'vercel.json'), 'utf8'))
const SECURITY_HEADERS = Object.fromEntries(
  vercel.headers.find((h) => h.source === '/(.*)').headers.map((h) => [h.key.toLowerCase(), h.value.replace(/https:\/\/[a-z0-9]+\.supabase\.co/g, API)]),
)
const RUN = String(Date.now()).slice(-7)
const PASSWORD = 'UX-Baseline-Journey-42-pass'
let failures = 0
const check = (name, ok, detail = '') => {
  if (!ok) failures++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`)
}
const sql = (q) => execFileSync('psql', [DB, '-v', 'ON_ERROR_STOP=1', '-qAt', '-c', q]).toString().trim()
const adminHeaders = { apikey: SERVICE, Authorization: `Bearer ${SERVICE}`, 'Content-Type': 'application/json' }
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i

const AXE = readFileSync(path.join(__dirname, '..', 'node_modules', 'axe-core', 'axe.min.js'), 'utf8')
async function axe(page) {
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => null))))
  await page.evaluate(AXE)
  return page.evaluate(async () => (await window.axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] })).violations.map((v) => `${v.id} x${v.nodes.length} [${v.nodes.map((n) => n.target.join(' ')).join('; ').slice(0, 160)}]`))
}
async function noSidewaysScroll(page, label) {
  const desktop = page.viewportSize()
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 760 })
    const sideways = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    check(`at ${width}px, ${label} has no sideways scrolling`, sideways <= 0, `${sideways}px`)
  }
  if (desktop) await page.setViewportSize(desktop)
}
async function screenChecks(page, label) {
  const v = await axe(page)
  check(`${label} has no WCAG 2.2 AA violations`, v.length === 0, v.join(', '))
  await noSidewaysScroll(page, label)
}

// A member with a name (setup's optional steps are skipped at the first sign-in).
async function createMember(email, username, displayName) {
  const r = await fetch(`${API}/auth/v1/admin/users`, { method: 'POST', headers: adminHeaders, body: JSON.stringify({ email, password: PASSWORD, email_confirm: true }) })
  const body = await r.json()
  if (!r.ok) throw new Error(`could not create ${email}: ${JSON.stringify(body)}`)
  sql(`select ops.grant_member_access('${body.id}', 'tester', 'ux-baseline-journey')`)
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
// The session the browser already holds (no extra sign-in: the local stack limits them).
const tokenOf = (page) =>
  page.evaluate(() => {
    const k = Object.keys(localStorage).find((x) => /^sb-.*-auth-token$/.test(x))
    return k ? JSON.parse(localStorage.getItem(k)).access_token : null
  })

const csp = []
const consoleErrors = []
async function newContext(browser) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce' })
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

;(async () => {
  const browser = await chromium.launch({
    args: ['--disable-features=LocalNetworkAccessChecks,BlockInsecurePrivateNetworkRequests,PrivateNetworkAccessSendPreflights'],
  })
  try {
    const d = await createMember(`uxb-d-${RUN}@example.test`, `uxbd${RUN}`, 'Dana Discover')
    const x = await createMember(`uxb-x-${RUN}@example.test`, `uxbx${RUN}`, 'Xavi Cooks')
    const y = await createMember(`uxb-y-${RUN}@example.test`, `uxby${RUN}`, 'Yara Travels')
    const foodPost = sql(`insert into social.posts (author_id, body, topic) values ('${x}', 'Weeknight dal in 20 minutes (${RUN})', 'food') returning id`).split('\n')[0]
    const travelPost = sql(`insert into social.posts (author_id, body, topic) values ('${y}', 'Three days in Lisbon on foot (${RUN})', 'travel') returning id`).split('\n')[0]

    // 1. Progressive Discovery: the server's tiers, in order, the second under its label.
    {
      const ctx = await newContext(browser)
      const page = await ctx.newPage()
      await signIn(page, `uxb-d-${RUN}@example.test`)
      // Interests after setup (its "Skip for now" saves none): food only.
      sql(`insert into social.member_topics (user_id, topic) values ('${d}', 'food') on conflict do nothing`)
      const token = await tokenOf(page)
      const server = await rpc(token, 'app_discover_feed', {})
      check('the server returns For you with a tier on every post', server.status === 200 && Array.isArray(server.body) && server.body.every((r) => r.tier === 1 || r.tier === 2), server.text.slice(0, 160))
      const tierOf = (id) => server.body.find((r) => r.id === id)?.tier ?? null
      check('in the member\'s interests: tier 1; outside them: tier 2', tierOf(foodPost) === 1 && (tierOf(travelPost) === 2 || tierOf(travelPost) === null), `food ${tierOf(foodPost)}, travel ${tierOf(travelPost)}`)
      const tiers = server.body.map((r) => r.tier)
      check('the server orders tier 1 before tier 2', tiers.every((t, i) => i === 0 || tiers[i - 1] <= t), tiers.join(','))
      await page.goto(`${APP}/app/discover`)
      const forYou = page.getByTestId('for-you')
      await forYou.getByText(`Weeknight dal in 20 minutes (${RUN})`).waitFor()
      const outside = forYou.getByTestId('for-you-outside')
      check('the tier 1 post is shown above the divider', (await outside.getByText(`Weeknight dal in 20 minutes (${RUN})`).count()) === 0)
      if (tierOf(travelPost) === 2) {
        await outside.getByText(`Three days in Lisbon on foot (${RUN})`).waitFor()
        check('the tier 2 post is under "New on Splitpost, outside your interests"',
          (await outside.getByRole('heading', { name: 'New on Splitpost, outside your interests' }).count()) === 1)
      } else {
        check('no outside-interests section when the server sends no tier 2', (await outside.count()) === 0)
      }
      // Never ranked by engagement: a like and a comment on the second post don't change the server's order.
      const before = (await rpc(token, 'app_discover_feed', {})).body.map((r) => r.id).join(',')
      sql(`insert into social.likes (user_id, post_id) values ('${x}', '${travelPost}') on conflict do nothing`)
      const after = (await rpc(token, 'app_discover_feed', {})).body.map((r) => r.id).join(',')
      check('engagement never reorders For you', before === after)
      // SP-UX-003 UX-08: the purpose line, said once.
      check('For you says "Discover what matters to you."', (await page.getByTestId('discover-purpose').innerText()).trim() === 'Discover what matters to you.')
      await screenChecks(page, 'Discover, For you in tiers')
      await ctx.close()
    }

    // 2. The real empty reason: following everyone.
    {
      const e = await createMember(`uxb-e-${RUN}@example.test`, `uxbe${RUN}`, 'Eve Everyone')
      const ctx = await newContext(browser)
      const page = await ctx.newPage()
      await signIn(page, `uxb-e-${RUN}@example.test`)
      sql(`insert into social.follows (follower_id, creator_id) select '${e}', m.id from social.visible_members m where m.id <> '${e}' on conflict do nothing`)
      const token = await tokenOf(page)
      const reason = await rpc(token, 'app_discover_empty_reason', {})
      check('the server says why For you is empty: follows_everyone', reason.status === 200 && reason.body === 'follows_everyone', reason.text)
      await page.goto(`${APP}/app/discover`)
      const empty = page.getByTestId('for-you-empty')
      await empty.waitFor()
      const said = (await empty.innerText()).replace(/\s+/g, ' ')
      check('Discover gives that reason in the approved words', said.includes('You follow everyone on Splitpost so far. Their posts are in Home.'), said)
      check('…with a way to Home', (await empty.getByRole('link', { name: /Home/ }).count()) >= 1)
      check('…and no posts', (await page.getByTestId('for-you').getByTestId('post').count()) === 0)
      await screenChecks(page, 'Discover, empty because you follow everyone')
      await ctx.close()
    }

    // 3. Post insights: the author's own card; nothing below 5 viewers; exact figures from 5.
    {
      const k = await createMember(`uxb-k-${RUN}@example.test`, `uxbk${RUN}`, 'Kemi Creator')
      const viewers = []
      for (let i = 0; i < 5; i++) viewers.push(await createMember(`uxb-v${i}-${RUN}@example.test`, `uxbv${i}${RUN}`, `Viewer ${i}`))
      // Two followers, recorded as app_follow records them (the follow and its history, before the views).
      for (const v of viewers.slice(0, 2)) {
        sql(`insert into social.follows (follower_id, creator_id) values ('${v}', '${k}') on conflict do nothing`)
        sql(`insert into social.follow_events (follower_id, creator_id, action, occurred_at) values ('${v}', '${k}', 'followed', now() - interval '1 hour')`)
      }
      const post = sql(`insert into social.posts (author_id, body) values ('${k}', 'Studio notes, week one (${RUN})') returning id`).split('\n')[0]
      for (const v of viewers.slice(0, 3)) sql(`insert into social.post_views (viewer_id, post_id, basis) values ('${v}', '${post}', 'visible')`)
      const ctx = await newContext(browser)
      const page = await ctx.newPage()
      await signIn(page, `uxb-k-${RUN}@example.test`)
      // UX-43 (SP-UX-002 M4): your own post is not on your own Home; its card is on your Profile.
      await page.goto(`${APP}/app/profile`)
      const card = page.getByTestId('profile-posts').getByTestId('post').filter({ hasText: `Studio notes, week one (${RUN})` })
      await card.waitFor()
      await card.getByTestId('post-views').waitFor()
      check('below 5 viewers the card shows no number', (await card.getByTestId('post-views').innerText()).trim() === '')
      // SP-UX-001 r2: the eye opens Post insights, a page of its own.
      check('the eye links to the post\'s Post insights', (await card.getByTestId('post-views').getAttribute('href')) === `/app/post/${post}/insights`)
      await card.getByTestId('post-views').click()
      await page.getByRole('heading', { name: 'Post insights', level: 1 }).waitFor()
      await page.getByTestId('insights-suppressed').first().waitFor()
      check('below 5 viewers the sheet shows no figure at all', (await page.getByTestId('audience-figures').count()) === 0
        && /Insights show after 5 viewers/.test(await page.getByTestId('insights-suppressed').first().innerText()))
      await screenChecks(page, 'post insights below the threshold')
      await page.goBack()
      await card.waitFor()
      const token = await tokenOf(page)
      const quiet = await rpc(token, 'app_post_insights', { p_post: post })
      check('the server suppresses every figure below 5 (no member id)', quiet.status === 200 && !UUID.test(JSON.stringify(quiet.body ?? '').replace(post, '')), quiet.text.slice(0, 200))
      // Two more viewers, and one of the five saves it: 5 unique, 1 engaged, 4 passive, 2 followers.
      for (const v of viewers.slice(3)) sql(`insert into social.post_views (viewer_id, post_id, basis) values ('${v}', '${post}', 'visible')`)
      sql(`insert into social.saves (member_id, post_id) values ('${viewers[4]}', '${post}') on conflict do nothing`)
      await page.reload()
      await card.getByTestId('post-views').waitFor()
      await page.waitForTimeout(800)
      check('from 5 viewers the card shows the count', /^5 viewers/.test((await card.getByTestId('post-views').textContent()).trim()), await card.getByTestId('post-views').textContent())
      await card.getByTestId('post-views').click()
      await page.waitForURL(`**/app/post/${post}/insights`)
      // SP-UX-001 UX-24: three views; the detail read (20261231500000, applied locally) answers.
      const figures = page.getByTestId('insight-view-overview').getByTestId('audience-figures')
      await figures.waitFor()
      check('Post insights reads the detail function', (await page.getByTestId('insight-views').getAttribute('data-source')) === 'detail')
      const fig = async (id) => (await figures.getByTestId(id).innerText()).replace(/\s+/g, ' ').trim()
      check('exact figures: 5 viewers, 1 engaged, 4 viewed only, 20%',
        (await fig('figure-unique')) === 'People reached 5' && (await fig('figure-engaged')) === 'People engaged 1' && (await fig('figure-passive')) === 'Viewed only 4' && (await fig('figure-rate')) === 'Engagement rate 20%',
        [await fig('figure-unique'), await fig('figure-engaged'), await fig('figure-passive'), await fig('figure-rate')].join(' | '))
      check('one save, no likes (a real zero), and total views not measured (never 0)',
        (await fig('meter-saves')) === 'Saves 1' && (await fig('meter-likes')) === 'Likes 0' && (await fig('figure-total-views')) === 'Total views Not measured yet',
        [await fig('meter-saves'), await fig('meter-likes'), await fig('figure-total-views')].join(' | '))
      await screenChecks(page, 'post insights overview')
      await page.getByRole('tab', { name: 'Audience' }).click()
      const splits = page.getByTestId('insight-view-audience')
      await page.locator('[data-testid="insight-view-audience"][aria-hidden="false"]').waitFor()
      const sp = async (id) => (await splits.getByTestId(id).innerText()).replace(/\s+/g, ' ')
      check('follower split at the time of viewing: 2 followers, 3 not following', /Followers 2 .*Not following 3/.test(await sp('split-follow')), await sp('split-follow'))
      check('new or returning: all 5 new to Kemi\'s posts', /New to your posts 5 .*Seen your posts before 0/.test(await sp('split-new')), await sp('split-new'))  // SP-UX-003 UX-10 labels
      check('how they found it is not measured', /Not measured yet/.test(await sp('audience-surface')))
      await page.keyboard.press('ArrowRight')
      await page.locator('[data-testid="insight-view-attention"][aria-hidden="false"]').waitFor()
      check('the arrow key opens Attention: viewing time for a text post comes later', /Viewing time isn't measured yet/.test(await page.getByTestId('insight-view-attention').innerText()))
      await screenChecks(page, 'post insights with figures')
      const det = await rpc(token, 'app_post_insights_detail', { p_post: post })
      check('the detail response holds no member id, and total views is null', det.status === 200 && !UUID.test(JSON.stringify(det.body).replace(post, '')) && det.body.overview.total_views === null, det.text.slice(0, 200))
      const full = await rpc(token, 'app_post_insights', { p_post: post })
      check('no member id appears in the response', full.status === 200 && !UUID.test(JSON.stringify(full.body).replace(post, '')), full.text.slice(0, 200))
      await ctx.close()
      // Anyone else is refused, and never sees the eye on someone else's card.
      const ctxO = await newContext(browser)
      const pageO = await ctxO.newPage()
      await signIn(pageO, `uxb-v0-${RUN}@example.test`)
      const other = await rpc(await tokenOf(pageO), 'app_post_insights', { p_post: post })
      check('a member who is not the author is refused', other.status >= 400 || other.body === null, `${other.status} ${other.text.slice(0, 120)}`)
      const otherDetail = await rpc(await tokenOf(pageO), 'app_post_insights_detail', { p_post: post })
      check('a member who is not the author is refused the detail', otherDetail.status >= 400, `${otherDetail.status} ${otherDetail.text.slice(0, 120)}`)
      // M3 (20261231600000): while post_viewer_counts is off (its default), another member gets no count and sees no eye.
      check('with the switch off, another member gets no count', sql("select enabled from ops.feature_switches where feature = 'post_viewer_counts'") === 'f'
        && (await rpc(await tokenOf(pageO), 'app_post_viewer_counts', { p_posts: [post] })).body.length === 0)
      await pageO.goto(`${APP}/app/post/${post}`)
      await pageO.getByTestId('post').waitFor()
      await pageO.waitForTimeout(800)
      check('with the switch off, someone else\'s post shows no eye', (await pageO.getByTestId('post-views').count()) === 0)
      // Decision F3 (Dec 1): once the switch is on (after privacy notice v1.1), everyone who may see the post sees its viewers from 5,
      // as a label (Post insights stays the author's). Turned on here for the rest of this section, and off again after it.
      sql("update ops.feature_switches set enabled = true where feature = 'post_viewer_counts'")
      const counts = await rpc(await tokenOf(pageO), 'app_post_viewer_counts', { p_posts: [post] })
      check('another member reads the post\'s 5 viewers, and nothing else (no member id)',
        counts.status === 200 && counts.body.length === 1 && counts.body[0].post_id === post && counts.body[0].viewers === 5 && Object.keys(counts.body[0]).join() === 'post_id,viewers',
        counts.text.slice(0, 160))
      const quietPost = sql(`insert into social.posts (author_id, body) values ('${k}', 'Quiet studio notes (${RUN})') returning id`).split('\n')[0]
      for (const v of viewers.slice(0, 4)) sql(`insert into social.post_views (viewer_id, post_id, basis) values ('${v}', '${quietPost}', 'visible')`)
      const quietCounts = await rpc(await tokenOf(pageO), 'app_post_viewer_counts', { p_posts: [quietPost] })
      check('below 5 viewers nothing is returned (never 0)', quietCounts.status === 200 && quietCounts.body.length === 0, quietCounts.text.slice(0, 120))
      const anonCounts = await fetch(`${API}/rest/v1/rpc/app_post_viewer_counts`, { method: 'POST', headers: { apikey: PUB, 'Content-Type': 'application/json' }, body: JSON.stringify({ p_posts: [post] }) })
      check('visitors without an account are refused', anonCounts.status >= 400, String(anonCounts.status))
      await pageO.goto(`${APP}/app/post/${post}`)
      await pageO.getByTestId('post').waitFor()
      const eyeO = pageO.getByTestId('post-views')
      await eyeO.waitFor()
      check('someone else\'s post shows the eye with "5 viewers", not a link or a button',
        (await eyeO.evaluate((e) => e.tagName)) === 'SPAN' && (await eyeO.getAttribute('title')) === '5 viewers'
          && (await eyeO.locator('[aria-hidden="true"]').last().innerText()).trim() === '5' && (await eyeO.locator('.sr-only').innerText()).trim() === '5 viewers'
          && (await eyeO.locator('a, button').count()) === 0 && (await pageO.getByRole('link', { name: /viewers/ }).count()) === 0,
        `${await eyeO.evaluate((e) => e.outerHTML.slice(0, 200))}`)
      await screenChecks(pageO, 'someone else\'s post with its viewer count')
      await pageO.goto(`${APP}/app/post/${quietPost}`)
      await pageO.getByTestId('post').waitFor()
      await pageO.waitForTimeout(800)
      check('below 5 viewers someone else\'s post shows no eye', (await pageO.getByTestId('post-views').count()) === 0)
      // A block either way: the count goes with the post.
      sql(`insert into social.blocks (blocker_id, blocked_id) values ('${k}', '${viewers[0]}') on conflict do nothing`)
      const blocked = await rpc(await tokenOf(pageO), 'app_post_viewer_counts', { p_posts: [post] })
      check('a member the author blocked gets no count', blocked.status === 200 && blocked.body.length === 0, blocked.text.slice(0, 120))
      sql(`delete from social.blocks where blocker_id = '${k}' and blocked_id = '${viewers[0]}'`)
      await pageO.goto(`${APP}/app/post/${post}/insights`)
      await pageO.getByTestId('post-insights-not-yours').waitFor()
      check('someone else\'s Post insights page shows no figures, only the reason', (await pageO.getByTestId('audience-figures').count()) === 0 && (await pageO.getByTestId('insights-suppressed').count()) === 0)
      sql("update ops.feature_switches set enabled = false where feature = 'post_viewer_counts'")
      await ctxO.close()
    }

    check('no Content Security Policy violations', csp.length === 0, csp.slice(0, 2).join(' | '))
    check('no console errors', consoleErrors.length === 0, consoleErrors.slice(0, 2).join(' | '))
  } catch (e) {
    failures++
    console.log(`FAIL  UX baseline journey stopped: ${e && e.message}`)
  } finally {
    await browser.close()
  }
  console.log(`UX baseline journey: ${failures === 0 ? 'all passed' : `${failures} failed`}`)
  process.exit(failures === 0 ? 0 : 1)
})()
