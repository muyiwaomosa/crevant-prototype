// Content (IP-4a, 20261202000000), in a real browser against a LOCAL Supabase
// with real Auth, with the production security headers.
//
//  1. A creator publishes a post with a topic from the composer; the card shows it.
//  2. The creator edits the post: new text, "Edited", the earlier version kept.
//  3. A follower saves it (the private Saved list) and shares it with their
//     followers from the Share sheet (SP-UX-001 UX-05): three options, the
//     register's points wording, a confirmation that states no number of
//     people, and the share listed on their own profile's Shared tab.
//  4. Reposts on Home (UX-04; SP-UX-002 M4, 20261231700000): someone who
//     follows the sharer but not the creator sees it on Home as "[Name]
//     reposted", once; someone who follows the creator sees it once, at its own
//     time, never moved or relabelled by reposts, and a second repost never
//     adds a card; undoing a repost removes it from the Reposts tab. Another
//     member's Reposts tab only while profile_reposts is on (off by default).
//  5. Discovery: For you is posts only; that person finds it on Topics with a reason, finds it by
//     search, and shares it (recorded once; the search itself is not stored).
// Every screen: WCAG 2.2 AA, 320 and 390 px, no CSP violations, no console errors.
// Run by scripts/e2e/auth-journey.sh.
const { chromium } = require('playwright')
const { execFileSync } = require('node:child_process')
const { readFileSync } = require('node:fs')
const path = require('node:path')
const { openPhotos, closePhotos, attachPhoto } = require('./lib/visual-post.cjs')

// The composer's topic (SP-UX-003 UX-03): "Choose a topic" opens the sheet; a tile under All topics chooses it.
async function pickTopic(page, name) {
  const picker = page.getByTestId('subject-picker')
  await picker.getByRole('button', { name: /^Choose a topic/ }).click()
  // The sheet is drawn at the top of the page (a portal), not inside the picker.
  await page.getByRole('dialog', { name: 'Choose a topic' }).getByRole('region', { name: 'All topics' }).getByRole('button', { name }).first().click()
}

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
const PASSWORD = 'Content-Journey-42-pass'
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

// A member with a finished profile: created, granted, named, and set up.
async function createMember(email, username, displayName) {
  const r = await fetch(`${API}/auth/v1/admin/users`, { method: 'POST', headers: adminHeaders, body: JSON.stringify({ email, password: PASSWORD, email_confirm: true }) })
  const body = await r.json()
  if (!r.ok) throw new Error(`could not create ${email}: ${JSON.stringify(body)}`)
  sql(`select ops.grant_member_access('${body.id}', 'tester', 'content-journey')`)
  sql(`update public.profiles set username = '${username}', display_name = '${displayName}' where id = '${body.id}'`)
  return body.id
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
  return { status: r.status, body: text ? JSON.parse(text) : null }
}

const csp = []
const consoleErrors = []
async function newContext(browser) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } })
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
  // Profile details are not set for these accounts: skip the optional steps once.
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
  const emailC = `cnt-c-${RUN}@example.test`
  const emailF = `cnt-f-${RUN}@example.test`
  const emailV = `cnt-v-${RUN}@example.test`
  const userC = `cntc${RUN}`
  const userF = `cntf${RUN}`
  const text = `A budget that finally works ${RUN}`
  try {
    const c = await createMember(emailC, userC, 'Cara Content')
    const f = await createMember(emailF, userF, 'Fola Follower')
    const v = await createMember(emailV, `cntv${RUN}`, 'Vee Viewer')
    // W follows the creator and both sharers; G is a second sharer.
    const emailW = `cnt-w-${RUN}@example.test`
    const emailG = `cnt-g-${RUN}@example.test`
    await createMember(emailW, `cntw${RUN}`, 'Wren Watcher')
    const g = await createMember(emailG, `cntg${RUN}`, 'Gil Second')
    const tokenF = await tokenFor(emailF)
    const tokenV = await tokenFor(emailV)
    const tokenW = await tokenFor(emailW)
    const tokenG = await tokenFor(emailG)
    await rpc(tokenF, 'app_follow', { p_creator: c })
    await rpc(tokenV, 'app_follow', { p_creator: f })
    for (const x of [c, f, g]) await rpc(tokenW, 'app_follow', { p_creator: x })
    await rpc(tokenG, 'app_follow', { p_creator: c })

    // 1 and 2. Publish with a topic, then edit.
    const ctxC = await newContext(browser)
    const pageC = await ctxC.newPage()
    await signIn(pageC, emailC)
    // SP-PRODUCT-007 (visual first): the post has a photo; its caption is the text edited below.
    openPhotos(sql)
    await pageC.goto(`${APP}/app/new`)
    await pageC.getByLabel('Write a post').fill(text)
    await attachPhoto(pageC)
    await pickTopic(pageC, /^Money/)
    await screenChecks(pageC, 'the composer with a topic')
    await pageC.getByRole('button', { name: 'Publish', exact: true }).click()
    // SP-UX-002 UX-46: Home, then View post in the confirmation.
    await pageC.waitForURL(`${APP}/app`)
    await pageC.getByRole('button', { name: 'View post' }).click()
    await pageC.waitForURL(/\/app\/post\//)
    await pageC.getByTestId('post-topic').waitFor()
    check('the published post shows its topic', (await pageC.getByTestId('post-topic').innerText()) === 'Money & business')
    const postId = sql(`select id from social.posts where author_id = '${c}' and body = '${text}'`)
    check('the topic is stored once', sql(`select topic from social.posts where id = '${postId}'`) === 'money')
    // SP-UX-001: the owner's actions are in the card's menu.
    await pageC.getByRole('button', { name: 'More options for your post' }).click()
    await pageC.getByRole('button', { name: 'Edit post' }).click()
    await pageC.getByLabel('Edit your post').fill(`${text}, updated`)
    await screenChecks(pageC, 'the post editor')
    await pageC.getByRole('button', { name: 'Save changes' }).click()
    await pageC.getByTestId('post-edited').waitFor()
    check('the edit shows the new text and "Edited"', (await pageC.getByText(`${text}, updated`).count()) === 1)
    check('the earlier version is kept', sql(`select previous_body from social.post_edits where post_id = '${postId}'`) === text)
    await ctxC.close()
    closePhotos(sql)

    // 3. Save, then Repost (SP-UX-001 r2: its own action again; the Share sheet is for outside Splitpost).
    const ctxF = await newContext(browser)
    const pageF = await ctxF.newPage()
    await signIn(pageF, emailF)
    await pageF.goto(`${APP}/app/post/${postId}`)
    await pageF.getByRole('button', { name: 'Save', exact: true }).click()
    await pageF.getByRole('button', { name: 'Saved (tap to remove)' }).waitFor()
    {
      const ids = await pageF.getByTestId('post-actions').locator(':scope > [data-testid]').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')))
      check('the actions read Like, Comment, Repost, Share, Save', JSON.stringify(ids) === JSON.stringify(['like-action', 'comment-count', 'repost-action', 'share-action', 'save-action']), ids.join(','))
    }
    await pageF.getByTestId('share-action').click()
    const sheet = pageF.getByTestId('share-sheet')
    await sheet.waitFor()
    check('the Share sheet is outside Splitpost only: two options, no "Share with my followers"', (await sheet.getByTestId('share-followers').count()) === 0
      && (await sheet.getByTestId('share-outside').count()) === 1 && (await sheet.getByTestId('share-copy').count()) === 1)
    {
      const said = (await sheet.innerText()).replace(/\s+/g, ' ')
      check('copying or sharing outside never earns by itself', /Nothing for the share itself/.test(said) && /Nothing for copying/.test(said), said)
      check('the sheet states no number of people who will see it', !/\d+\s+(people|followers|members|views)/i.test(said), said)
    }
    await screenChecks(pageF, 'the Share sheet')
    await pageF.keyboard.press('Escape')
    await sheet.waitFor({ state: 'detached' })
    const repostButton = pageF.getByTestId('repost-action')
    const repostCall = async (fn, action) => {
      const [res] = await Promise.all([
        pageF.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname === `/rest/v1/rpc/${fn}`),
        action(),
      ])
      return res.status()
    }
    const shareStatus = await repostCall('app_repost', () => repostButton.click())
    check('the server accepted the repost (the same app_repost path as before)', shareStatus === 200 || shareStatus === 204, String(shareStatus))
    const toast = pageF.getByTestId('toast-region').getByText('Added to your Reposts.')
    await toast.waitFor()
    check('the confirmation speaks of eligibility, never a count of viewers', !/\d/.test(await toast.innerText()))
    // The button's own words; the confirmed points float (UX-41, aria-hidden) may already sit inside it.
    const ownText = await repostButton.evaluate((el) => { const c = el.cloneNode(true); c.querySelectorAll('[data-testid="cp-float"]').forEach((f) => f.remove()); return c.textContent })
    check('once reposted, Repost shows it: pressed, "Reposted"', (await repostButton.getAttribute('aria-pressed')) === 'true' && /^Reposted/.test(ownText), ownText)
    // Undo from the toast, then repost again: still one repost row and one award, never a second card or award.
    const undoStatus = await repostCall('app_unrepost', () => pageF.getByTestId('toast-region').getByRole('button', { name: 'Undo' }).click())
    check('Undo in the toast takes the repost back', (undoStatus === 200 || undoStatus === 204) && sql(`select count(*) from social.reposts where reposter_id = '${f}' and post_id = '${postId}'`) === '0', String(undoStatus))
    await pageF.waitForFunction(() => document.querySelector('[data-testid="repost-action"]')?.getAttribute('aria-pressed') === 'false')
    await pageF.waitForFunction(() => !document.querySelector('[data-testid="repost-action"]')?.hasAttribute('disabled'))
    const again = await repostCall('app_repost', () => repostButton.click())
    check('reposting again is accepted', again === 200 || again === 204, String(again))
    await pageF.waitForFunction(() => document.querySelector('[data-testid="repost-action"]')?.getAttribute('aria-pressed') === 'true')
    check('undo and redo leave one repost row', sql(`select count(*) from social.reposts where reposter_id = '${f}' and post_id = '${postId}'`) === '1')
    check('…and at most one repost award for this post', Number(sql(`select count(*) from sim.points_ledger where member_id = '${f}' and post_id = '${postId}' and action = 'repost' and status <> 'reversal'`) || '0') <= 1)
    await pageF.goto(`${APP}/app/saved`)
    await pageF.getByText(`${text}, updated`).waitFor()
    check('the Saved list shows the saved post', true)
    await screenChecks(pageF, 'the Saved list')
    check('save and the first repost are each one event', /^post_saved,post_reposted/.test(sql(`select string_agg(name, ',' order by id) from analytics.events where actor_id = '${f}' and name in ('post_saved', 'post_reposted')`)))
    check('saving makes the follower an Active Supporter', sql(`select social.is_active_supporter('${f}', '${c}')`) === 't')
    // The own-profile Reposts tab (UX-04; "Shared" before r2): the repost, attributed to its creator, visible only to its owner.
    await pageF.goto(`${APP}/app/profile`)
    await pageF.getByRole('tab', { name: 'Reposts' }).click()
    const sharedTab = pageF.getByTestId('profile-shared')
    const sharedCard = sharedTab.getByTestId('post').filter({ hasText: `${text}, updated` })
    await sharedCard.waitFor()
    check('the Reposts tab lists the repost once (after undo and redo), attributed to its creator', (await sharedCard.count()) === 1 && (await sharedCard.getByRole('link', { name: 'Cara Content', exact: true }).count()) === 1)
    check('the Reposts tab says only its owner sees it', (await sharedTab.getByTestId('profile-shared-private').innerText()).includes('Only you can see this'))
    await screenChecks(pageF, 'the profile Reposts tab')
    await ctxF.close()

    // 4. Resurfacing (UX-04): a follower of the sharer sees the post once, labelled "[Name] reposted".
    const ctxV = await newContext(browser)
    const pageV = await ctxV.newPage()
    await signIn(pageV, emailV)
    await pageV.goto(`${APP}/app`)
    await pageV.getByTestId('reposted-by').first().waitFor()
    const by = await pageV.getByTestId('reposted-by').first().innerText()
    check('the resurfaced card says who reposted it', /Fola Follower\s+reposted/.test(by), by)
    check('the shared post appears once', (await pageV.getByText(`${text}, updated`).count()) === 1)
    {
      // UX-004-03: the original author and the sharer apart, each linking to their own profile.
      const card = pageV.getByTestId('post').filter({ hasText: `${text}, updated` }).first()
      const hrefs = async (scope, href) => (await scope.locator(`a[href="${href}"]`).evaluateAll((els) => els.map((e) => { const c = e.cloneNode(true); c.querySelectorAll('[aria-hidden="true"]').forEach((h) => h.remove()); return c.textContent.trim() })))
      const byLine = card.getByTestId('reposted-by')
      const sharer = await hrefs(byLine, `/app/u/${userF}`)
      const author = await hrefs(card, `/app/u/${userC}`)
      check('the sharer\'s name links to their profile', JSON.stringify(sharer) === JSON.stringify(['Fola Follower']), sharer.join(' | '))
      check('the original author\'s picture, name and username link to their profile', JSON.stringify(author) === JSON.stringify(["Cara Content's profile", 'Cara Content', `@${userC}`]), author.join(' | '))
      check('the card keeps the original post: its id, author and time', (await card.getByTestId('post-permalink').getAttribute('href')) === `/app/post/${postId}`)
      check('no link or button inside another', (await card.locator('a a, a button, button a, button button').count()) === 0)
      await byLine.getByRole('link', { name: 'Fola Follower', exact: true }).click()
      await pageV.getByRole('heading', { name: 'Fola Follower', level: 1 }).waitFor()
      check('the sharer\'s name opens their profile', pageV.url().endsWith(`/app/u/${userF}`), pageV.url())
      check('with profile_reposts off (the default), the Reposts tab is not shown on someone else\'s profile', sql("select enabled from ops.feature_switches where feature = 'profile_reposts'") === 'f' && (await pageV.getByRole('tab', { name: 'Reposts' }).count()) === 0)
      check('…and the server refuses another member\'s list', /not_found/.test(JSON.stringify((await rpc(tokenV, 'app_member_shares_page', { p_member: f })).body)))
      // UX-33: with the switch on, the visitor sees the tab and Fola's repost, attributed to its creator.
      sql("update ops.feature_switches set enabled = true where feature = 'profile_reposts'")
      try {
        await pageV.reload()
        await pageV.getByRole('tab', { name: 'Reposts' }).click()
        const item = pageV.getByTestId('profile-shared').getByTestId('shared-item')
        await item.first().waitFor()
        check('with profile_reposts on, a visitor sees the member\'s Reposts, each the original by its creator', (await item.count()) === 1 && /^Fola Follower reposted this/.test(await item.first().innerText()) && (await item.first().getByTestId('post').getAttribute('aria-label')) === 'Post by Cara Content')
        check('…with no "only you" note', (await pageV.getByTestId('profile-shared-private').count()) === 0)
        await screenChecks(pageV, 'another member\'s Reposts tab')
      } finally {
        sql("update ops.feature_switches set enabled = false where feature = 'profile_reposts'")
      }
      await pageV.reload()
      await pageV.getByRole('heading', { name: 'Fola Follower', level: 1 }).waitFor()
      await pageV.getByTestId('profile-posts').waitFor()
      check('switched off again: no Reposts tab', (await pageV.getByRole('tab', { name: 'Reposts' }).count()) === 0)
      await pageV.goBack()
      await pageV.getByTestId('reposted-by').first().waitFor()
    }
    await screenChecks(pageV, 'Home with a shared post')

    // W follows the creator as well (SP-UX-002 M4): the post appears once, at its own time; reposts never move
    // or relabel a followed creator's post (the coverage commitment). A second repost never adds a card.
    {
      const ctxW = await newContext(browser)
      const pageW = await ctxW.newPage()
      await signIn(pageW, emailW)
      await pageW.goto(`${APP}/app`)
      const cards = pageW.getByTestId('post').filter({ hasText: `${text}, updated` })
      await cards.first().waitFor()
      await pageW.waitForTimeout(800)
      const order = async () => pageW.getByTestId('post-permalink').evaluateAll((els) => els.map((e) => e.getAttribute('href')))
      const before = await order()
      check('a member who follows the creator sees the post once, never a duplicate card', (await cards.count()) === 1 && before.filter((h) => h === `/app/post/${postId}`).length === 1)
      check('…as the original post, with no repost line (a followed creator\'s post is never relabelled)', (await cards.first().getByTestId('reposted-by').count()) === 0)
      const second = await rpc(tokenG, 'app_repost', { p_post: postId })
      check('a second member shares it', second.status < 300, JSON.stringify(second.body).slice(0, 120))
      await pageW.reload()
      await cards.first().waitFor()
      await pageW.waitForTimeout(800)
      check('after a second share: still one card', (await cards.count()) === 1)
      check('…in the same place: reposts never move a followed creator\'s post', JSON.stringify(await order()) === JSON.stringify(before))
      await ctxW.close()
    }

    // Undo (UX-04) by tapping Repost again: the repost leaves the Reposts tab.
    {
      const ctxF2 = await newContext(browser)
      const pageF2 = await ctxF2.newPage()
      await signIn(pageF2, emailF)
      await pageF2.goto(`${APP}/app/post/${postId}`)
      await pageF2.waitForFunction(() => document.querySelector('[data-testid="repost-action"]')?.getAttribute('aria-pressed') === 'true')
      await pageF2.getByTestId('repost-action').click()
      // SP-PRODUCT-004: removing a repost asks first, in view; nothing changes until it is confirmed.
      await pageF2.getByTestId('remove-repost-confirm').waitFor()
      check('removing a repost asks first, and changes nothing until confirmed', sql(`select count(*) from social.reposts where reposter_id = '${f}' and post_id = '${postId}'`) === '1')
      await pageF2.getByTestId('remove-repost-confirm').click()
      await pageF2.getByTestId('toast-region').getByText('Repost undone.').waitFor()
      check('undoing removes the share', sql(`select count(*) from social.reposts where reposter_id = '${f}' and post_id = '${postId}'`) === '0')
      await pageF2.goto(`${APP}/app/profile`)
      await pageF2.getByRole('tab', { name: 'Reposts' }).click()
      await pageF2.getByTestId('profile-shared-empty').waitFor()
      check('…and it leaves the Reposts tab', (await pageF2.getByTestId('profile-shared').getByTestId('post').count()) === 0)
      await ctxF2.close()
    }

    // 5. Discovery (20261203000000): For you is posts only; a topic's posts are on Topics; search, share.
    await pageV.goto(`${APP}/app/discover`)
    // One layout (Nov 28): compact tabs under the search box, For you first.
    await pageV.getByRole('tab', { name: 'For you' }).click()
    await pageV.getByTestId('for-you').waitFor()
    // SP-UX-003 UX-08: For you is posts only; people are on the People tab (the old creators tier is gone).
    const forYouGroups = await pageV.locator('[data-testid="for-you"] [role="group"]:not([data-testid="for-you-creators"] *)').count()
    const peopleAmongPosts = await pageV.locator('[data-testid="person-row"]:not([data-testid="for-you-creators"] *)').count()
    check('For you shows posts, with people only in the labelled "Creators to discover" tier (UX-004-02, UX-11)', forYouGroups === 0 && peopleAmongPosts === 0, `${forYouGroups} groups, ${peopleAmongPosts} people rows among posts`)
    await screenChecks(pageV, 'Discover, For you')
    await pageV.getByRole('tab', { name: 'Topics' }).click()
    await pageV.getByTestId('topic-grid').getByRole('button', { name: 'Money & business' }).click()  // SP-UX-003 UX-08: a searchable grid
    const focused = pageV.getByRole('listitem').filter({ hasText: `${text}, updated` }).filter({ hasText: 'In Money & business, the topic you chose' })
    await focused.first().waitFor()
    check('Topics shows the chosen topic\'s post from someone not followed, with its reason', (await focused.count()) === 1)
    check('the topic is kept in the URL', /[?&]topic=money\b/.test(pageV.url()), pageV.url())
    await screenChecks(pageV, 'Discover, Topics')
    await pageV.getByLabel('Search people, posts and topics').fill('budget')
    await pageV.getByRole('button', { name: 'Search', exact: true }).click()
    // SP-GAM-002 section 10: a search shows the open tab's results. Topics finds topics ("budget" names none);
    // For you, with the search kept, finds the post by its words.
    await pageV.getByText('No topic matches "budget".', { exact: false }).waitFor()
    await pageV.getByRole('tab', { name: 'For you' }).click()
    await pageV.getByRole('region', { name: 'Posts' }).getByText(`${text}, updated`).waitFor()
    check('search finds the post by its words', true)
    // The topic's words find its posts too, not only the exact label (here, a word of "Money & business").
    await pageV.getByLabel('Search people, posts and topics').fill('business tips')
    await pageV.getByRole('button', { name: 'Search', exact: true }).click()
    await pageV.getByRole('region', { name: 'Posts' }).getByText(`${text}, updated`).waitFor()
    check('searching a topic\'s words finds its eligible post', true)
    await pageV.getByLabel('Search people, posts and topics').fill('budget')
    await pageV.getByRole('button', { name: 'Search', exact: true }).click()
    await pageV.getByRole('region', { name: 'Posts' }).getByText(`${text}, updated`).waitFor()
    await screenChecks(pageV, 'Discover search results')
    await ctxV.grantPermissions(['clipboard-read', 'clipboard-write'])
    // SP-UX-001 UX-05: Share opens the sheet; "Copy link" records the share with the share token in the link.
    await pageV.getByRole('region', { name: 'Posts' }).getByTestId('share-action').first().click()
    await pageV.getByTestId('share-copy').click()
    for (let i = 0; i < 20 && sql(`select count(*) from social.shares where member_id = '${v}'`) === '0'; i++) await new Promise((r) => setTimeout(r, 250))
    check('the share is recorded once, as one event', sql(`select count(*) from social.shares where member_id = '${v}'`) === '1'
      && sql(`select count(*) from analytics.events where name = 'post_shared' and actor_id = '${v}'`) === '1')
    {
      const copied = await pageV.evaluate(() => navigator.clipboard.readText())
      check('the copied link carries the share token', /\/p\/[0-9a-f-]+\?(.*&)?s=/.test(copied), copied)
    }
    check('nothing about the search was stored', sql(`select count(*) from analytics.events where actor_id = '${v}' and props::text ilike '%budget%'`) === '0')
    await ctxV.close()

    check('no Content Security Policy violations', csp.length === 0, csp.slice(0, 2).join(' | '))
    check('no console errors', consoleErrors.length === 0, consoleErrors.slice(0, 2).join(' | '))
  } catch (e) {
    failures++
    console.log(`FAIL  content journey stopped: ${e && e.message}`)
  } finally {
    await browser.close()
  }
  console.log(`Content journey: ${failures === 0 ? 'all passed' : `${failures} failed`}`)
  process.exit(failures === 0 ? 0 : 1)
})()
