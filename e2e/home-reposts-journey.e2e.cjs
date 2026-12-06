// SP-UX-002 M4 (20261231700000), the multi-account acceptance journey, in a
// real browser against a LOCAL Supabase with real Auth and the production
// security headers.
//
//   D follows A, B, C and E, not the creator X; A is in D's Clique.
//  1. A, B and C repost one of X's posts. D sees exactly one card, "A and 2
//     others reposted", with X's identity and counts, at A's first repost.
//  2. The same after a refresh, on every page ("Show older posts", and the
//     server paged one row at a time), and in Following and My Clique.
//  3. E reposts: the attribution updates ("A and 3 others reposted") and the
//     card does not move. A undoes ("B and 2 others reposted") and redoes:
//     it never moves.
//  4. Coverage: every eligible post by a followed member appears exactly
//     once; D's own posts are left out by design (UX-43).
//  5. UX-43, only for the viewer's own Home: D's own post never shows on D's
//     Home (any filter), even when A reposts it, while A's repost still
//     brings it to A's followers ("Ama Reposter reposted", D's identity); X
//     never sees X's post on X's Home though people X follows reposted it;
//     D's own reposts never add or move anything on D's Home, yet still reach
//     D's followers ("Dee Viewer reposted").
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
const PASSWORD = 'Home-Reposts-Journey-42-pass'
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

async function createMember(email, username, displayName) {
  const r = await fetch(`${API}/auth/v1/admin/users`, { method: 'POST', headers: adminHeaders, body: JSON.stringify({ email, password: PASSWORD, email_confirm: true }) })
  const body = await r.json()
  if (!r.ok) throw new Error(`could not create ${email}: ${JSON.stringify(body)}`)
  sql(`select ops.grant_member_access('${body.id}', 'tester', 'home-reposts-journey')`)
  sql(`update public.profiles set username = '${username}', display_name = '${displayName}' where id = '${body.id}'`)
  return body.id
}
async function tokenFor(email) {
  const r = await fetch(`${API}/auth/v1/token?grant_type=password`, { method: 'POST', headers: { apikey: PUB, 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: PASSWORD }) })
  const body = await r.json()
  if (!body.access_token) throw new Error(`no session for ${email}: ${JSON.stringify(body).slice(0, 200)}`)
  return body.access_token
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
async function must(token, fn, args) {
  const r = await rpc(token, fn, args)
  if (r.status >= 300) throw new Error(`${fn} failed: ${r.status} ${r.text.slice(0, 200)}`)
  return r.body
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
  const email = (k) => `hrj-${k}-${RUN}@example.test`
  const names = { a: 'Ama Reposter', b: 'Ben Reposter', c: 'Cy Reposter', e: 'Eve Reposter', x: 'Xan Creator', d: 'Dee Viewer' }
  try {
    const id = {}
    for (const k of Object.keys(names)) id[k] = await createMember(email(k), `hrj${k}${RUN}`, names[k])
    const token = {}
    for (const k of ['a', 'b', 'c', 'e']) token[k] = await tokenFor(email(k))

    const ctx = await newContext(browser)
    const page = await ctx.newPage()
    await signIn(page, email('d'))
    const tokenD = await tokenOf(page)
    for (const k of ['a', 'b', 'c', 'e']) await must(tokenD, 'app_follow', { p_creator: id[k] })
    await must(tokenD, 'app_clique_add', { p_creator: id.a })
    check('D follows A, B, C and E, and not the creator X', sql(`select count(*) from social.follows where follower_id = '${id.d}'`) === '4' && sql(`select count(*) from social.follows where follower_id = '${id.d}' and creator_id = '${id.x}'`) === '0')

    // X's post, liked by two and commented on once (counts to keep), then reposted by A, B and C in that order.
    const xText = `Field notes from Xan ${RUN}`
    const xPost = sql(`insert into social.posts (author_id, body, created_at) values ('${id.x}', '${xText}', now() - interval '3 days') returning id`).split('\n')[0]
    await must(token.e, 'app_like', { p_post: xPost })
    await must(token.b, 'app_like', { p_post: xPost })
    sql(`insert into social.comments (post_id, author_id, body) values ('${xPost}', '${id.c}', 'Great notes, thank you.')`)
    for (const k of ['a', 'b', 'c']) {
      await must(token[k], 'app_repost', { p_post: xPost })
      await new Promise((r) => setTimeout(r, 50))
    }
    const anchor = sql(`select first_at from social.repost_firsts where reposter_id = '${id.a}' and post_id = '${xPost}'`)
    // Own and followed posts: some older, and more than a page newer than the reposts (so the card is on page 2).
    sql(`insert into social.posts (author_id, body, created_at) values ('${id.d}', 'Dee own post ${RUN}', now() - interval '1 day')`)
    for (const k of ['a', 'c', 'e']) sql(`insert into social.posts (author_id, body, created_at) values ('${id[k]}', '${names[k]} older post ${RUN}', now() - interval '2 days')`)
    sql(`insert into social.posts (author_id, body) select '${id.b}', 'Ben newer post ' || g || ' ${RUN}' from generate_series(1, 24) g`)
    sql(`insert into social.posts (author_id, body) values ('${id.a}', 'Ama newest post ${RUN}')`)

    const serverList = async (filter, limit, as = tokenD) => {
      const rows = []
      let cursor = {}
      for (let i = 0; i < 200; i++) {
        const page1 = await must(as, 'app_home_feed_page', { p_filter: filter, p_limit: limit, ...cursor })
        rows.push(...page1)
        if (page1.length < limit) break
        const last = page1[page1.length - 1]
        cursor = { p_before_at: last.activity_at, p_before_id: last.id }
      }
      return rows
    }
    const ids = (rows) => rows.map((r) => r.id)
    const xRow = (rows) => rows.filter((r) => r.id === xPost)

    // 1. The server: one row for X's post at A's first repost, named A and B, three reposters.
    const all20 = await serverList('all', 20)
    {
      const x = xRow(all20)
      check('the server lists X\'s post once', x.length === 1, String(x.length))
      check('…at A\'s first repost', x[0] && Date.parse(x[0].activity_at) === Date.parse(anchor), `${x[0] && x[0].activity_at} vs ${anchor}`)
      check('…naming A then B, of 3 reposters', x[0] && JSON.stringify(x[0].reposters.map((r) => r.id)) === JSON.stringify([id.a, id.b]) && x[0].reposter_count === 3)
      check('…as X\'s post with its own counts', x[0] && x[0].author_id === id.x && Number(x[0].like_count) === 2 && Number(x[0].comment_count) === 1)
      check('…on the second page (more than 20 newer posts)', ids(all20).indexOf(xPost) >= 20, String(ids(all20).indexOf(xPost)))
    }
    // Coverage: every own and followed post exactly once.
    // The coverage commitment: every eligible post by a followed member; D's own posts are left out by design (UX-43).
    const expected = sql(`select id from social.posts where deleted_at is null and author_id in ('${id.a}', '${id.b}', '${id.c}', '${id.e}') order by id`).split('\n')
    const ownPosts = sql(`select id from social.posts where author_id = '${id.d}' order by id`).split('\n')
    const coverage = (list) => expected.every((p) => list.filter((x) => x === p).length === 1)
    check('UX-43: D\'s own post is not on D\'s Home', !ids(all20).some((p) => ownPosts.includes(p)))
    check('coverage: every followed post appears exactly once (server, 20 a page)', coverage(ids(all20)) && new Set(ids(all20)).size === all20.length, `${all20.length} rows, ${expected.length} expected + X`)
    check('…and nothing else but X\'s post', all20.length === expected.length + 1)
    const all1 = await serverList('all', 1)
    check('paged one row at a time, the same list in the same order', JSON.stringify(ids(all1)) === JSON.stringify(ids(all20)))
    const following = await serverList('following', 20)
    check('Following: the same list and the same attribution', JSON.stringify(ids(following)) === JSON.stringify(ids(all20)) && JSON.stringify(xRow(following)[0].reposters) === JSON.stringify(xRow(all20)[0].reposters))
    const clique = await serverList('clique', 20)
    check('My Clique: A\'s posts and X\'s post (A, in the Clique, reposted it), once, same time and names', JSON.stringify(ids(clique).filter((p) => p !== xPost).sort()) === JSON.stringify(sql(`select id from social.posts where author_id = '${id.a}' order by id`).split('\n')) && xRow(clique).length === 1 && xRow(clique)[0].activity_at === xRow(all20)[0].activity_at && xRow(clique)[0].reposter_count === 3)

    // The app: load every page and read the cards.
    const loadAll = async () => {
      await page.getByTestId('post').first().waitFor()
      for (let i = 0; i < 10; i++) {
        const more = page.getByRole('button', { name: 'Show older posts' })
        if ((await more.count()) === 0) break
        const before = await page.getByTestId('post').count()
        await more.click()
        await page.waitForFunction((n) => document.querySelectorAll('[data-testid="post"]').length > n, before, { timeout: 15000 })
        await page.waitForTimeout(300)
      }
    }
    const shown = async () => page.getByTestId('post-permalink').evaluateAll((els) => els.map((e) => e.getAttribute('href').replace('/app/post/', '')))
    const xCard = () => page.getByTestId('post').filter({ has: page.locator(`[data-testid="post-permalink"][href="/app/post/${xPost}"]`) })
    const readCard = async () => {
      const card = xCard()
      return {
        n: await card.count(),
        line: (await card.first().getByTestId('reposted-by').innerText()).trim(),
        author: await card.first().getAttribute('aria-label'),
        likes: (await card.first().getByTestId('like-action').innerText()).replace(/\D/g, ''),
      }
    }

    // 2. Home (UX-49: one default feed, no filter strip; the Clique first, then everyone, newest first).
    await page.goto(`${APP}/app`)
    await loadAll()
    check('UX-49: Home has no All / Following / My Clique strip', (await page.getByRole('radiogroup').count()) === 0 && (await page.getByTestId('home-filter').count()) === 0)
    check('UX-49: the Clique row stays on Home (catch-up for unseen Clique posts)', (await page.getByTestId('clique-row').locator('a[href^="/app/catch-up/"]').count()) > 0)
    {
      const list = await shown()
      const card = await readCard()
      check('Home shows exactly one card for X\'s post', card.n === 1 && list.filter((p) => p === xPost).length === 1)
      check('…reading "Ama Reposter and 2 others reposted"', card.line === 'Ama Reposter and 2 others reposted', card.line)
      check('…with X\'s identity and counts', card.author === `Post by ${names.x}` && card.likes === '2', `${card.author}, ${card.likes} likes`)
      check('coverage on Home: every followed post exactly once, none of D\'s own', coverage(list) && list.length === expected.length + 1, `${list.length} cards`)
      await xCard().first().scrollIntoViewIfNeeded()
      await screenChecks(page, 'Home with a post reposted by three people')
    }
    // The default feed is the server's default list in its order, after the unseen Clique posts that lead it; then a refresh.
    const firstGroup = async () => page.locator('[data-testid="clique-first-group"] [data-testid="post-permalink"]').evaluateAll((els) => els.map((e) => e.getAttribute('href').replace('/app/post/', '')))
    const defaultShown = await shown()
    {
      const lead = await firstGroup()
      check('the default Home shows the server\'s default list in its order (after the Clique-first posts), each post once, X\'s post once', JSON.stringify(defaultShown.slice(lead.length)) === JSON.stringify(ids(all20).filter((p) => !lead.includes(p))) && JSON.stringify([...defaultShown].sort()) === JSON.stringify([...ids(all20)].sort()), `${defaultShown.length} cards, ${lead.length} first`)
      check('…with the same attribution', (await readCard()).line === 'Ama Reposter and 2 others reposted')
    }
    await page.reload()
    await loadAll()
    check('after a refresh: the same cards, each once', JSON.stringify([...(await shown())].sort()) === JSON.stringify([...defaultShown].sort()))
    // An old ?feed= address (before UX-49) opens the same default feed.
    await page.goto(`${APP}/app?feed=clique`)
    await loadAll()
    check('UX-49: an old ?feed=clique address shows the default feed, with no strip', JSON.stringify([...(await shown())].sort()) === JSON.stringify([...defaultShown].sort()) && (await page.getByRole('radiogroup').count()) === 0)

    // 3. E reposts: attribution updates, the card does not move.
    const at = (rows) => xRow(rows)[0] && xRow(rows)[0].activity_at
    await must(token.e, 'app_repost', { p_post: xPost })
    let after = await serverList('all', 20)
    check('a fourth reposter E: still one row, at the same time, in the same place', JSON.stringify(ids(after)) === JSON.stringify(ids(all20)) && at(after) === at(all20))
    await page.goto(`${APP}/app`)
    await loadAll()
    const sameSet = async () => JSON.stringify([...(await shown())].sort()) === JSON.stringify([...defaultShown].sort())
    check('…and on Home: "Ama Reposter and 3 others reposted", still one card', (await readCard()).line === 'Ama Reposter and 3 others reposted' && (await readCard()).n === 1 && (await sameSet()), (await readCard()).line)
    // A undoes: the next earliest reposter is named first; the card stays put.
    await must(token.a, 'app_unrepost', { p_post: xPost })
    after = await serverList('all', 20)
    check('A undoes: the card does not move', JSON.stringify(ids(after)) === JSON.stringify(ids(all20)) && at(after) === at(all20))
    await page.reload()
    await loadAll()
    check('…and reads "Ben Reposter and 2 others reposted"', (await readCard()).line === 'Ben Reposter and 2 others reposted' && (await readCard()).n === 1 && (await sameSet()), (await readCard()).line)
    // A redoes: never moves it.
    await must(token.a, 'app_repost', { p_post: xPost })
    after = await serverList('all', 20)
    check('A redoes: the card does not move', JSON.stringify(ids(after)) === JSON.stringify(ids(all20)) && at(after) === at(all20))
    await page.goto(`${APP}/app`)
    await loadAll()
    {
      const list = await shown()
      const card = await readCard()
      check('…and Home still shows it once, "Ama Reposter and 3 others reposted"', card.n === 1 && card.line === 'Ama Reposter and 3 others reposted', card.line)
      check('coverage after undo and redo: every followed post exactly once', coverage(list) && list.length === expected.length + 1)
    }
    check('read-only: no repost award or ledger row for D', sql(`select count(*) from sim.points_ledger where member_id = '${id.d}'`) === '0')

    // 5. UX-43: the exclusion is the viewer's own Home only.
    const tokenX = await tokenFor(email('x'))
    await must(tokenX, 'app_follow', { p_creator: id.a })
    await must(tokenX, 'app_follow', { p_creator: id.b })
    await must(token.a, 'app_follow', { p_creator: id.d })
    const dOwn = ownPosts[0]
    await must(token.a, 'app_repost', { p_post: dOwn })
    for (const f of ['all', 'following', 'clique']) {
      const rows = await serverList(f, 20)
      check(`UX-43: D's own post, reposted by A (followed, in the Clique), is not on D's Home (${f})`, !rows.some((r) => r.author_id === id.d))
      const xs = await serverList(f, 20, tokenX)
      check(`UX-43: X never sees X's own post on X's Home, though A and B (followed by X) reposted it (${f})`, !xs.some((r) => r.author_id === id.x))
    }
    {
      const xs = await serverList('all', 20, tokenX)
      const card = xs.filter((r) => r.id === dOwn)
      check('A\'s repost still reaches A\'s followers: X (follows A, not D) gets D\'s post once, "Ama Reposter reposted", with D\'s identity', card.length === 1 && card[0].author_id === id.d && card[0].reposter_count === 1 && card[0].reposters[0].id === id.a, JSON.stringify(card).slice(0, 200))
    }
    // D's own reposts: a post already on D's Home (X's) and one by a creator D doesn't follow (Z, reposted by no one else).
    const z = await createMember(email('z'), `hrjz${RUN}`, 'Zed Elsewhere')
    const zPost = sql(`insert into social.posts (author_id, body, created_at) values ('${z}', 'Zed elsewhere ${RUN}', now() - interval '4 days') returning id`).split('\n')[0]
    const beforeOwn = await serverList('all', 20)
    await must(tokenD, 'app_repost', { p_post: xPost })
    await must(tokenD, 'app_repost', { p_post: zPost })
    {
      const now = await serverList('all', 20)
      check('UX-43: D\'s own reposts add nothing and move nothing on D\'s Home', JSON.stringify(ids(now)) === JSON.stringify(ids(beforeOwn)) && !ids(now).includes(zPost))
      check('…and never count in D\'s own attribution of X\'s post', JSON.stringify(xRow(now)[0]) === JSON.stringify(xRow(beforeOwn)[0]))
      const a = await serverList('all', 20, token.a)
      const zCard = a.filter((r) => r.id === zPost)
      check('D\'s repost still reaches D\'s followers: A (follows D, not Z) gets Z\'s post once, "Dee Viewer reposted"', zCard.length === 1 && zCard[0].author_id === z && zCard[0].reposters[0].id === id.d && zCard[0].reposter_count === 1)
    }
    await page.goto(`${APP}/app`)
    await loadAll()
    {
      const list = await shown()
      check('on D\'s Home: none of D\'s own posts, not Z\'s post, X\'s post once with the same attribution', !list.some((p) => ownPosts.includes(p) || p === zPost) && (await readCard()).line === 'Ama Reposter and 3 others reposted' && list.filter((p) => p === xPost).length === 1)
      check('coverage after D\'s own reposts: every followed post exactly once', coverage(list) && list.length === expected.length + 1, `${list.length} cards`)
    }
    await ctx.close()
  } catch (e) {
    failures++
    console.log(`FAIL  the journey stopped: ${e && e.stack ? e.stack : e}`)
  } finally {
    await browser.close()
  }
  check('no Content Security Policy violations', csp.length === 0, csp.slice(0, 3).join(' | '))
  check('no console errors', consoleErrors.length === 0, consoleErrors.slice(0, 3).join(' | '))
  console.log(failures === 0 ? '\nHome reposts journey: all checks passed' : `\nHome reposts journey: ${failures} check(s) failed`)
  process.exit(failures === 0 ? 0 : 1)
})()
