// TEST ONLY: photographs the Cobalt Signature foundation (SP-UX-001 work
// package A) in the real members area and sign-in page, mounted by the
// screenshot harness (e2e/harness/signature) with sample data, and runs axe
// (WCAG 2.2 AA) on each screen. Usage:
//
//   node_modules/.bin/vite build --config e2e/harness/signature.vite.config.ts
//   node_modules/.bin/vite preview --config e2e/harness/signature.vite.config.ts --host 127.0.0.1 --port 4181
//   HARNESS_URL=http://127.0.0.1:4181 OUT=/some/dir node e2e/signature-screenshots.cjs [prefix]
//
// Writes <prefix>-<screen>-<width>.png into OUT; prints axe violations and
// fails if a page errors, scrolls sideways or has a violation.
'use strict'
const { chromium } = require('playwright')
const path = require('node:path')
const { mkdirSync, readFileSync } = require('node:fs')

const BASE = process.env.HARNESS_URL
if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(BASE || '')) throw new Error('Set HARNESS_URL to the local harness, for example http://127.0.0.1:4181')
const OUT = process.env.OUT || path.join(__dirname, '..', 'e2e-dist', 'signature-shots')
const PREFIX = process.argv[2] || 'shot'
mkdirSync(OUT, { recursive: true })
const AXE = readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8')

const SHOTS = (process.env.SHOTS || 'home,profile,signin,account,split,discover').split(',')
// SP-UX-001 C and E: each `act` opens the state to photograph (a sheet, the inline comments).
const openPostControl = (text, testId) => async (page) => {
  const card = page.locator('[data-testid="post"]', { hasText: text }).first()
  await card.scrollIntoViewIfNeeded()
  await card.locator(`[data-testid="${testId}"]`).click()
}
// SP-UX-001 UX-21: starts the tour and moves on until the stop is showing (and its anchor found, or given up on).
const tourTo = (stop) => async (page) => {
  await page.getByRole('button', { name: 'Start', exact: true }).click()
  for (let i = 0; i < 6; i++) {
    await page.waitForFunction(() => document.querySelector('[data-testid="app-tour"]')?.getAttribute('data-anchor') !== 'searching', null, { timeout: 5000 })
    if ((await page.getAttribute('[data-testid="app-tour"]', 'data-stop')) === stop) return
    await page.click('[data-testid="tour-next"]')
  }
  throw new Error(`stop ${stop} not reached`)
}
// SP-UX-001 UX-24 and UX-19: Ada's own post (Pepper soup), a tab of Post insights, and a photo to crop as a cover.
const PEPPER = '20000000-0000-4000-8000-000000000006'
const tab = (name) => async (page) => page.getByRole('tab', { name }).click()
const COVER_PHOTO = path.join(__dirname, '..', 'public', 'media', 'tour', 'posts', 'theo-trail.jpg')
// UX-50/51: the profile's order and what it no longer holds.
async function profileChecks(page, own) {
  for (const id of ['owner-entries', 'insights-entry', 'help-entry', 'settings-entry']) if ((await page.locator(`[data-testid="${id}"]`).count()) !== 0) throw new Error(`the profile shows ${id}`)
  const order = await page.evaluate(() =>
    [...document.querySelectorAll('[data-testid="profile"] [data-testid]')]
      .map((e) => e.getAttribute('data-testid'))
      .filter((t) => ['profile-cover-band', 'profile-picture', 'profile-identity', 'profile-counts', 'profile-actions', 'profile-posts'].includes(t)),
  )
  const want = ['profile-cover-band', 'profile-picture', 'profile-identity', 'profile-counts', 'profile-actions', 'profile-posts']
  if (JSON.stringify(order) !== JSON.stringify(want)) throw new Error(`profile order ${order.join(',')}`)
  if (own && (await page.getByRole('link', { name: 'Edit profile' }).count()) !== 1) throw new Error('no Edit profile')
  for (const t of ['header-insights', 'header-settings']) if ((await page.locator(`[data-testid="${t}"]`).count()) !== 1) throw new Error(`no ${t}`)
}
const SCREENS = {
  home: { url: '/app', ready: '[data-testid="clique-row"]' },
  score: { url: '/app', ready: '[data-testid="score-chip"]', act: async (page) => page.click('[data-testid="score-chip"]'), after: '[role="dialog"]' },
  share: { url: '/app', ready: '[data-testid="post"]', act: openPostControl('Golden hour', 'share-action'), after: '[data-testid="share-sheet"]' },
  comments: {
    url: '/app',
    ready: '[data-testid="post"]',
    act: async (page) => {
      await openPostControl('strength sessions', 'comment-toggle')(page)
      await page.waitForSelector('[data-testid="inline-comment"]')
      await page.locator('[data-testid="inline-comments"]').evaluate((el) => el.closest('[data-testid="post"]').scrollIntoView({ block: 'center' }))
    },
    after: '[data-testid="inline-comments"] textarea',
  },
  // UX-43: your own posts are on your Profile, never on your own Home.
  'post-insights': { url: '/app/profile', ready: '[data-testid="post"]', act: openPostControl('Pepper soup', 'post-views'), after: '[data-testid="audience-figures"]' },
  'post-insights-quiet': { url: '/app/profile?quiet=1', ready: '[data-testid="post"]', act: openPostControl('Pepper soup', 'post-views'), after: '[data-testid="insights-suppressed"]' },
  audience: {
    url: '/app/insights',
    ready: '[data-testid="audience-summary"]',
    act: async (page) => page.locator('[data-testid="audience-summary-section"]').evaluate((el) => el.scrollIntoView({ block: 'start' })),
  },
  profile: { url: '/app/profile', ready: '[data-testid="profile-header"]' },
  signin: { url: '/sign-in', ready: 'form' },
  register: { url: '/register/0123456789abcdef', ready: 'form' },
  setpassword: { url: '/auth/set-password', ready: 'form' },
  account: { url: '/app/account', ready: 'h1' },
  split: { url: '/app/split', ready: 'h1' },
  discover: { url: '/app/discover', ready: 'h1' },
  // SP-UX-001 B: the welcome (once per account), setup, the tour and its replays.
  'welcome-1': { url: '/app?sp=welcome', ready: '[data-testid="welcome"]' },
  'welcome-2': { url: '/app?sp=welcome', ready: '[data-testid="welcome"]', steps: ['next'] },
  'welcome-3': { url: '/app?sp=welcome', ready: '[data-testid="welcome"]', steps: ['next', 'next'] },
  'welcome-4': { url: '/app?sp=welcome', ready: '[data-testid="welcome"]', steps: ['next', 'next', 'next'] },
  'welcome-5': { url: '/app?sp=welcome', ready: '[data-testid="welcome"]', steps: ['next', 'next', 'next', 'next'] },
  setup: { url: '/app?sp=welcome', ready: '[data-testid="welcome"]', steps: ['skip'], then: 'form' },
  'tour-offer': { url: '/app?sp=tour', ready: '[data-testid="home-tour-entry"]' },
  // SP-UX-002 UX-30/31: the six-stop tour, one shot per stop (the spotlight on the real element, or the practice card).
  ...Object.fromEntries(
    ['home', 'discover', 'connect', 'engage', 'points', 'split'].map((stop) => [
      `tour-${stop}`,
      { url: '/app?sp=tour', ready: '[data-testid="home-tour-entry"]', act: tourTo(stop), after: `[data-testid="app-tour"][data-stop="${stop}"]` },
    ]),
  ),
  'tour-engage-practised': {
    url: '/app?sp=tour',
    ready: '[data-testid="home-tour-entry"]',
    act: async (page) => {
      await tourTo('engage')(page)
      await page.click('[data-testid="tour-like"]')
      await page.click('[data-testid="tour-comment"]')
      await page.fill('#tour-comment-input', 'That light is unreal.')
      await page.click('[data-testid="tour-comment-send"]')
      await page.click('[data-testid="tour-repost"]')
    },
    after: '[data-testid="tour-example-comment"]',
  },
  // SP-UX-002: Exit tour on every stop; a member saved at interactive-1's Share is offered stop 4 of 6 and resumes there.
  'tour-resume-legacy': {
    url: '/app?sp=tourlegacy',
    ready: '[data-testid="home-tour-entry"][data-state="resume"]',
    act: async (page) => {
      if (!(await page.getByTestId('home-tour-entry').innerText()).includes('stop 4 of 6')) throw new Error('not offered at stop 4 of 6')
      await page.getByRole('button', { name: 'Resume', exact: true }).click()
    },
    after: '[data-testid="app-tour"][data-stop="engage"]',
  },
  'tour-points-nofigures': { url: '/app?sp=nofigures', ready: '[data-testid="home-tour-entry"]', act: tourTo('points'), after: '[data-testid="app-tour"][data-stop="points"]' },
  'tour-done': { url: '/app?sp=tour', ready: '[data-testid="home-tour-entry"]', steps: ['notnow'] },
  help: { url: '/app/help', ready: '[data-testid="help-tour"]' },
  'account-replays': { url: '/app/account', ready: '[data-testid="help-tour"]' },
  'welcome-replay': { url: '/app/welcome', ready: '[data-testid="welcome"]' },
  'official-welcome': { url: '/app?sp=official', ready: '[data-testid="official-welcome"]' },
  // SP-UX-001 D: progressive Discovery and the composer's topic prompt.
  'discover-tiers': { url: '/app/discover?sp=tiers', ready: '[data-testid="for-you-creators"]', full: true },
  'discover-tier2': { url: '/app/discover?sp=tier2', ready: '[data-testid="for-you-creators"]', full: true },
  'discover-follows-everyone': { url: '/app/discover?sp=follows_everyone', ready: '[data-testid="for-you-empty"]' },
  'discover-no-recent-posts': { url: '/app/discover?sp=no_recent_posts', ready: '[data-testid="for-you-creators"]', full: true },
  'discover-no-topics': { url: '/app/discover?sp=no_topics', ready: '[data-testid="for-you-creators"]', full: true },
  composer: { url: '/app/new', ready: '[data-composer-section="topic"]' },
  // SP-UX-001 work package F: profile identity, the Shared tab and My Split (?h= picks the harness state).
  // UX-50/51: the Cobalt Signature header; no Insights, Help or Settings rows on the profile (they are in the header and Settings).
  'profile-own': { url: '/app/profile', ready: '[data-testid="profile-header"]', full: true, act: async (page) => profileChecks(page, true) },
  'profile-other': { url: '/app/u/priya', ready: '[data-testid="profile-header"]', full: true, act: async (page) => profileChecks(page, false) },
  'profile-shared': { url: '/app/profile?tab=shared', ready: '[data-testid="shared-item"]', full: true },
  'profile-shared-empty': { url: '/app/profile?tab=shared&h=early', ready: '[data-testid="profile-shared-empty"]', prep: "document.querySelector('[data-testid=\"profile-tabs\"]').scrollIntoView({ block: 'start' }); window.scrollBy(0, -80)" },
  'split-unified': { url: '/app/split', ready: '[data-testid="split-points-hero"]', full: true },
  'split-early': { url: '/app/split?h=early', ready: '[data-testid="split-points-hero"]', full: true },
  'split-legacy': { url: '/app/split?h=legacy', ready: '[data-testid="split-points-hero"]', full: true },
  // SP-UX-001 r2: the header's Insights hub and Settings, Boost (a stub), a card's action row, Repost, Post insights
  // as a page, the Reposts tab, and swipe-to-dismiss (a drag on the handle, with reduced motion as this run's context).
  insights: { url: '/app/insights', ready: '[data-testid="audience-summary"]', full: true },
  // UX-51: Help & getting started first in Settings, Sign out the last thing on the page.
  settings: {
    url: '/app/settings',
    ready: '[data-testid="settings-list"]',
    act: async (page) => {
      if ((await page.locator('[data-testid="settings-help"][href="/app/help"]').count()) !== 1) throw new Error('Settings has no Help & getting started')
      const last = await page.evaluate(() => {
        const all = [...document.querySelectorAll('[data-testid="member-column"] a, [data-testid="member-column"] button')]
        return all[all.length - 1]?.closest('[data-testid="settings-sign-out"]') ? 'sign-out' : all[all.length - 1]?.textContent
      })
      if (last !== 'sign-out') throw new Error(`the last control in Settings is ${last}`)
    },
    full: true,
  },
  // SP-UX-001 UX-22: Boost your score from app_boost_overview, before it (the schedule), at the daily limit, and an activity's sheet.
  boost: { url: '/app/boost', ready: '[data-testid="boost-body"]', full: true },
  // Ways to earn, scrolled into view (the founder acceptance set).
  'boost-earn': { url: '/app/boost', ready: '[data-testid="boost-earn"]', prep: "document.querySelector('[data-testid=\"boost-earn\"]').scrollIntoView({ block: 'start' }); window.scrollBy(0, -72)" },
  'boost-fallback': { url: '/app/boost?sp=noboost', ready: '[data-testid="boost-body"]', full: true },
  'boost-limit': { url: '/app/boost?sp=boostlimit', ready: '[data-testid="boost-limit"]' },
  'boost-detail': {
    url: '/app/boost',
    ready: '[data-testid="boost-earn-row"]',
    act: async (page) => page.click('[data-testid="boost-earn-row"][data-action="video_completion"]'),
    after: '[data-testid="boost-detail"]',
  },
  'boost-why': {
    url: '/app/boost',
    ready: '[data-testid="boost-why"]',
    act: async (page) => {
      await page.click('[data-testid="boost-why"] summary')
      await page.click('[data-testid="boost-qualifying"] summary')
      await page.locator('[data-testid="boost-why"]').evaluate((el) => el.scrollIntoView({ block: 'start' }))
    },
  },
  card: { url: '/app', ready: '[data-testid="post-actions"]', element: () => '[data-testid="post"]', prep: "document.querySelector('[data-testid=\"post\"]').scrollIntoView({ block: 'center' })" },
  // Acceptance set: the engagement row on your own post, and on another member's post with its viewer count.
  'card-mine': {
    // UX-43: your own posts are on your Profile, never on your own Home.
    url: '/app/profile',
    ready: '[data-testid="post-actions"]',
    element: () => '[data-testid="post"]:has-text("Pepper soup")',
    prep: "[...document.querySelectorAll('[data-testid=\"post\"]')].find((p) => p.textContent.includes('Pepper soup'))?.scrollIntoView({ block: 'center' })",
  },
  'card-other': {
    url: '/app',
    ready: '[data-testid="post-actions"]',
    element: () => '[data-testid="post"]:has-text("Golden hour")',
    prep: "[...document.querySelectorAll('[data-testid=\"post\"]')].find((p) => p.textContent.includes('Golden hour'))?.scrollIntoView({ block: 'center' })",
  },
  'home-empty': { url: '/app?sp=emptyhome', ready: '[data-testid="quiet-feed"]' },
  // SP-UX-002 M4: Home from app_home_feed_page (one card per original post, "A and 2 others reposted").
  // UX-49: no All / Following / My Clique strip; the default feed has every followed post and repost once,
  // never the member's own, with the Clique row (catch-up) above it.
  'home-reposts': { url: '/app?sp=reposts', ready: '[data-testid="reposted-by"]', full: true },
  'home-default': {
    url: '/app?sp=reposts',
    ready: '[data-testid="reposted-by"]',
    act: async (page) => {
      await page.waitForSelector('[data-testid="home-feed"][data-loaded="true"]')
      await page.waitForFunction(() => document.querySelectorAll('[data-testid="reposted-by"]').length === 3 && document.querySelectorAll('[data-testid="post"]').length === 7)
      if ((await page.locator('[data-testid="home-filter"], [role="radiogroup"], [role="tablist"]').count()) !== 0) throw new Error('Home shows a filter strip (UX-49)')
      if ((await page.locator('[data-testid="clique-row"] a[href^="/app/catch-up/"]').count()) === 0) throw new Error('the Clique row has no catch-up link')
      const lines = await page.locator('[data-testid="reposted-by"]').allInnerTexts()
      const want = ['Marcus Bell and 2 others reposted', 'Lena Fischer and Jordan Ellis reposted', 'Priya Raman reposted']
      if (JSON.stringify(lines.map((l) => l.trim())) !== JSON.stringify(want)) throw new Error(`attribution lines: ${JSON.stringify(lines)}`)
      if ((await page.locator('[data-testid="post"]', { hasText: 'Market morning in Marrakech' }).count()) !== 1) throw new Error('the reposted post is not shown exactly once')
      if ((await page.locator('[data-testid="post"]', { hasText: 'Pepper soup' }).count()) !== 0) throw new Error('Home lists the member\'s own post (UX-43)')
    },
    after: '[data-testid="clique-row"]',
  },
  // SP-UX-002 M4 (UX-44): the Followers / Following lists (your own; someone else's with follow_lists_public on), and the count links.
  'follow-list-own': { url: '/app/u/ada/followers', ready: '[data-testid="follow-row"]', full: true },
  'follow-list-following': { url: '/app/u/ada/following', ready: '[data-testid="follow-row"]', full: true },
  'follow-list-other': { url: '/app/u/priya/following?sp=lists', ready: '[data-testid="follow-row"]', full: true },
  'follow-list-search': {
    url: '/app/u/ada/followers',
    ready: '[data-testid="follow-row"]',
    act: async (page) => {
      await page.fill('#follow-list-search', 'zz')
      await page.waitForSelector('[data-testid="follow-list-empty"]')
    },
    after: '[data-testid="follow-list-empty"]',
  },
  'follow-list-off': { url: '/app/u/priya/following', ready: 'text=This list isn\'t available' },
  'profile-count-links': { url: '/app/u/priya?sp=lists', ready: '[data-testid="profile-followers-link"]' },
  'profile-visitor-reposts': { url: '/app/u/priya?sp=reposts&tab=reposts', ready: '[data-testid="shared-item"]', full: true },
  'card-own': {
    url: '/app',
    ready: '[data-testid="post-views"]',
    element: () => '[data-testid="post"]:has([data-testid="post-views"])',
    prep: "document.querySelector('[data-testid=\"post-views\"]').closest('[data-testid=\"post\"]').scrollIntoView({ block: 'center' })",
  },
  repost: {
    url: '/app',
    ready: '[data-testid="post"]',
    act: async (page) => {
      await openPostControl('Golden hour', 'repost-action')(page)
      const r = page.locator('[data-testid="post"]', { hasText: 'Golden hour' }).first().locator('[data-testid="repost-action"]')
      await page.waitForFunction((el) => el.getAttribute('aria-pressed') === 'true', await r.elementHandle())
    },
    after: '[data-testid="toast-action"]',
  },
  // SP-UX-002 package A: the For you grid (UX-38), a tile's full post with the way back and the tall photo held to 4:5 (UX-35),
  // Back to the same place in the grid, Sign out at the foot of Settings (UX-39) and Help's Reposts line.
  'discover-grid': { url: '/app/discover?sp=grid', ready: '[data-testid="discover-grid"]', full: true },
  'discover-post': {
    url: '/app/discover?sp=grid',
    ready: '[data-testid="discover-tile"]',
    act: async (page) => page.locator('[data-testid="discover-tile"]').first().click(),
    after: '[data-testid="post-from-discover"]',
  },
  'discover-back': {
    url: '/app/discover?sp=grid',
    ready: '[data-testid="discover-tile"]',
    act: async (page) => {
      const tile = page.locator('[data-testid="discover-tile"]').nth(13)
      await tile.scrollIntoViewIfNeeded()
      await page.evaluate(() => window.scrollBy(0, 120))
      const before = await page.evaluate(() => window.scrollY)
      await tile.click()
      await page.waitForSelector('[data-testid="post-from-discover"]')
      await page.click('[aria-label="Back to Discover"]')
      await page.waitForSelector('[data-testid="discover-grid"]')
      await page.waitForTimeout(300)
      const after = await page.evaluate(() => window.scrollY)
      if (Math.abs(after - before) > 2) throw new Error(`Back from a Discover post: scrolled to ${after}, was ${before}`)
    },
    after: '[data-testid="discover-grid"]',
  },
  'settings-signout': { url: '/app/settings', ready: '[data-testid="settings-sign-out"]', prep: 'window.scrollTo(0, document.documentElement.scrollHeight)' },
  'help-reposts': { url: '/app/help', ready: '[data-testid="help-reposts"]', prep: "document.querySelector('[data-testid=\"help-reposts\"]').scrollIntoView({ block: 'center' })" },
  'post-insights-page': { url: '/app/post/20000000-0000-4000-8000-000000000006/insights', ready: '[data-testid="audience-figures"]' },
  'post-insights-not-yours': { url: '/app/post/20000000-0000-4000-8000-000000000002/insights', ready: '[data-testid="post-insights-not-yours"]' },
  // SP-UX-001 UX-24: Post insights in three views (swipe or tabs), the hub's top posts; UX-19: profile covers (?ih= picks the state, harness insights.ts).
  'pi-overview': { url: `/app/post/${PEPPER}/insights`, ready: '[data-testid="insight-view-overview"] [data-testid="audience-figures"]', full: true },
  'pi-audience': { url: `/app/post/${PEPPER}/insights`, ready: '[data-testid="insight-views"]', act: tab('Audience'), after: '[data-testid="insight-view-audience"][aria-hidden="false"]', full: true },
  'pi-attention': { url: `/app/post/${PEPPER}/insights`, ready: '[data-testid="insight-views"]', act: tab('Attention'), after: '[data-testid="insight-view-attention"][aria-hidden="false"]' },
  'pi-video': { url: `/app/post/${PEPPER}/insights?ih=video`, ready: '[data-testid="insight-views"]', act: tab('Attention'), after: '[data-testid="video-retention"]', full: true },
  'pi-fewvideo': { url: `/app/post/${PEPPER}/insights?ih=fewvideo`, ready: '[data-testid="insight-views"]', act: tab('Attention'), after: '[data-testid="video-suppressed"]' },
  // SP-UX-002 UX-45: the Post Connection Score chip on cards and its Post insights section (?ps=, harness insights.ts).
  'post-score-cards': { url: '/app?ps=on', ready: '[data-testid="post-score-chip"]', full: true },
  'pi-post-score': {
    url: `/app/post/${PEPPER}/insights?ps=on`,
    ready: '[data-testid="post-score-section"]',
    prep: "document.querySelector('[data-testid=\"post-score-section\"]').scrollIntoView({ block: 'start' }); window.scrollBy(0, -72)",
    full: true,
  },
  'pi-post-score-quiet': { url: `/app/post/${PEPPER}/insights?ps=quiet`, ready: '[data-testid="post-score-suppressed"]' },
  'pi-quiet': { url: `/app/post/${PEPPER}/insights?quiet=1`, ready: '[data-testid="insights-suppressed"]' },
  'pi-basic': { url: `/app/post/${PEPPER}/insights?ih=basic`, ready: '[data-testid="insight-views"][data-source="basic"]' },
  'pi-swipe': {
    url: `/app/post/${PEPPER}/insights`,
    ready: '[data-testid="insight-views"]',
    act: async (page) => {
      // A swipe is a horizontal scroll of the track: the tabs follow where it settles.
      await page.locator('[data-testid="insight-track"]').evaluate((el) => (el.scrollLeft = el.clientWidth * 2))
      await page.waitForTimeout(400)
      const selected = await page.getByRole('tab', { selected: true }).innerText()
      if (selected !== 'Attention') throw new Error(`after a swipe to the third view, ${selected} is selected`)
      // The arrow keys move between tabs (and the views follow).
      await page.getByRole('tab', { name: 'Attention' }).focus()
      await page.keyboard.press('ArrowLeft')
      await page.waitForTimeout(500)
      const now = await page.getByRole('tab', { selected: true }).innerText()
      if (now !== 'Audience') throw new Error(`ArrowLeft selected ${now}`)
      const left = await page.locator('[data-testid="insight-track"]').evaluate((el) => Math.round(el.scrollLeft / el.clientWidth))
      if (left !== 1) throw new Error(`the views did not follow the tab (${left})`)
    },
    after: '[data-testid="insight-view-audience"][aria-hidden="false"]',
  },
  hub: { url: '/app/insights', ready: '[data-testid="top-posts"]', full: true },
  'hub-top': { url: '/app/insights', ready: '[data-testid="top-posts"]', prep: "document.querySelector('[data-testid=\"content-insights\"]').scrollIntoView({ block: 'start' }); window.scrollBy(0, -72)" },
  'hub-notop': { url: '/app/insights?ih=notop', ready: '[data-testid="content-insights"] [data-testid="not-yet-measured"]', prep: "document.querySelector('[data-testid=\"content-insights\"]').scrollIntoView({ block: 'start' }); window.scrollBy(0, -72)" },
  'cover-off': {
    url: '/app/profile',
    ready: '[data-testid="profile-header"]',
    act: async (page) => {
      if ((await page.locator('[data-testid="cover-edit"]').count()) !== 0) throw new Error('the cover button shows while covers are off')
      if ((await page.locator('[data-testid="custom-cover"]').count()) !== 0) throw new Error('a custom cover shows while covers are off')
    },
  },
  'cover-profile': { url: '/app/profile?ih=cover', ready: '[data-testid="custom-cover"]', full: true },
  'cover-other': {
    url: '/app/u/priya?ih=cover',
    ready: '[data-testid="custom-cover"]',
    act: async (page) => {
      if ((await page.locator('[data-testid="cover-edit"]').count()) !== 0) throw new Error("another member's profile offers to edit the cover")
    },
  },
  'cover-editor': { url: '/app/profile?ih=cover', ready: '[data-testid="cover-edit"]', act: async (page) => page.click('[data-testid="cover-edit"]'), after: '[data-testid="cover-editor"] [data-testid="custom-cover"]' },
  'cover-crop': {
    url: '/app/profile?ih=nocover',
    ready: '[data-testid="cover-edit"]',
    act: async (page) => {
      await page.click('[data-testid="cover-edit"]')
      await page.setInputFiles('[data-testid="cover-file"]', COVER_PHOTO)
      const img = page.locator('[data-testid="cover-cropper"] img')
      await img.waitFor()
      const before = await img.evaluate((el) => el.style.top)
      await page.locator('[data-testid="cover-cropper"]').focus()
      await page.keyboard.press('ArrowDown')
      const after = await img.evaluate((el) => el.style.top)
      if (before === after) throw new Error('the arrow keys did not move the crop')
    },
    after: '[data-testid="cover-cropper"]',
  },
  'cover-upload': {
    url: '/app/profile?ih=nocover',
    ready: '[data-testid="cover-edit"]',
    act: async (page) => {
      await page.click('[data-testid="cover-edit"]')
      await page.setInputFiles('[data-testid="cover-file"]', COVER_PHOTO)
      await page.locator('[data-testid="cover-cropper"]').waitFor()
      await page.getByRole('button', { name: 'Save cover' }).click()
      await page.locator('[data-testid="cover-progress"]').waitFor()
    },
    after: '[data-testid="cover-progress"]',
  },
  'cover-focus': {
    url: '/app/profile?ih=cover',
    ready: '[data-testid="cover-edit"]',
    act: async (page) => {
      await page.click('[data-testid="cover-edit"]')
      await page.getByRole('button', { name: 'Reposition' }).click()
      const point = page.locator('[data-testid="cover-focus"]')
      await point.focus()
      await page.keyboard.press('ArrowLeft')
      await page.keyboard.press('ArrowLeft')
      const f = await point.getAttribute('data-focus')
      if (f !== '0.4,0.62') throw new Error(`the arrow keys left the focal point at ${f}`)
    },
    after: '[data-testid="cover-focus"]',
  },
  // UX-50: the saved, repositioned and removed states (the harness keeps the change for the page's life).
  'cover-saved': {
    url: '/app/profile?ih=nocover',
    ready: '[data-testid="cover-edit"]',
    act: async (page) => {
      await page.click('[data-testid="cover-edit"]')
      await page.setInputFiles('[data-testid="cover-file"]', COVER_PHOTO)
      await page.locator('[data-testid="cover-cropper"]').waitFor()
      await page.getByRole('button', { name: 'Save cover' }).click()
      await page.locator('[data-testid="cover-editor"]').waitFor({ state: 'detached', timeout: 8000 })
      await page.locator('[data-testid="profile-cover-band"] [data-testid="custom-cover"]').waitFor()
      if ((await page.getByRole('button', { name: 'Edit cover' }).count()) !== 1) throw new Error('no Edit cover after saving')
    },
    after: '[data-testid="toast-region"] [role="status"]',
  },
  'cover-repositioned': {
    url: '/app/profile?ih=cover',
    ready: '[data-testid="cover-edit"]',
    act: async (page) => {
      await page.click('[data-testid="cover-edit"]')
      await page.getByRole('button', { name: 'Reposition' }).click()
      const point = page.locator('[data-testid="cover-focus"]')
      await point.focus()
      for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowUp')
      await page.getByRole('button', { name: 'Save position' }).click()
      await page.locator('[data-testid="cover-editor"]').waitFor({ state: 'detached', timeout: 8000 })
      await page.waitForFunction(() => document.querySelector('[data-testid="profile-cover-band"] [data-testid="custom-cover"]')?.style.objectPosition === '50% 42%', null, { timeout: 8000 })
    },
    after: '[data-testid="toast-region"] [role="status"]',
  },
  'cover-removed': {
    url: '/app/profile?ih=cover',
    ready: '[data-testid="cover-edit"]',
    act: async (page) => {
      await page.click('[data-testid="cover-edit"]')
      await page.getByRole('button', { name: 'Remove cover' }).click()
      await page.locator('[data-testid="cover-remove-confirm"]').getByRole('button', { name: 'Remove', exact: true }).click()
      await page.locator('[data-testid="cover-editor"]').waitFor({ state: 'detached', timeout: 8000 })
      await page.locator('[data-testid="profile-cover-band"] [data-testid="custom-cover"]').waitFor({ state: 'detached', timeout: 8000 })
      if ((await page.getByRole('button', { name: 'Add cover' }).count()) !== 1) throw new Error('no Add cover after removing')
    },
    after: '[data-testid="toast-region"] [role="status"]',
  },
  'cover-remove': {
    url: '/app/profile?ih=cover',
    ready: '[data-testid="cover-edit"]',
    act: async (page) => {
      await page.click('[data-testid="cover-edit"]')
      await page.getByRole('button', { name: 'Remove cover' }).click()
    },
    after: '[data-testid="cover-remove-confirm"]',
  },
  'profile-reposts': { url: '/app/profile?tab=reposts', ready: '[data-testid="shared-item"]' },
  'score-boost': { url: '/app', ready: '[data-testid="score-chip"]', act: async (page) => page.click('[data-testid="score-chip"]'), after: '[data-testid="boost-button"]' },
  'share-swipe': {
    url: '/app',
    ready: '[data-testid="post"]',
    act: async (page) => {
      await openPostControl('Golden hour', 'share-action')(page)
      await page.waitForSelector('[data-testid="share-sheet"]')
      const desk = page.viewportSize().width >= 900
      const box = await page.locator('[data-testid="sheet-handle"]').boundingBox()
      const x = box.x + box.width / 2
      const y = box.y + 12
      const dragTo = async (dy) => {
        await page.mouse.move(x, y)
        await page.mouse.down()
        for (let i = 1; i <= 6; i++) await page.mouse.move(x, y + (dy * i) / 6)
        await page.mouse.up()
      }
      // A short drag springs back; the sheet stays.
      await dragTo(30)
      await page.waitForTimeout(300)
      if (!(await page.locator('[data-testid="share-sheet"]').isVisible())) throw new Error('a short drag closed the sheet')
      const t = await page.locator('[data-testid="sheet"]').evaluate((el) => el.style.transform)
      if (t) throw new Error(`the sheet did not spring back (${t})`)
      // A long drag closes it on phones (at once, with reduced motion); the desktop dialog doesn't move, and Escape closes it.
      await dragTo(320)
      await page.waitForTimeout(300)
      const open = await page.locator('[data-testid="share-sheet"]').count()
      if (!desk && open !== 0) throw new Error('a long drag did not close the sheet')
      if (desk) {
        if (open !== 1) throw new Error('the desktop dialog closed on a drag')
        await page.keyboard.press('Escape')
        await page.waitForTimeout(200)
        if ((await page.locator('[data-testid="share-sheet"]').count()) !== 0) throw new Error('Escape did not close the sheet')
      }
      // Focus goes back to the Share button.
      const back = await page.evaluate(() => document.activeElement?.getAttribute('data-testid'))
      if (back !== 'share-action') throw new Error(`focus went to ${back}, not back to Share`)
    },
  },
  // My Split (r2): the earnings kept apart, and the detail opened from "More about My Split".
  'split-earned': { url: '/app/split', ready: '[data-testid="split-earned"]', prep: "document.querySelector('[data-testid=\"split-earned\"]').scrollIntoView({ block: 'start' }); window.scrollBy(0, -72)" },
  // Decision 5 (Dec 1): Potential monthly support, opened.
  'split-support': {
    url: '/app/split',
    ready: '[data-testid="split-potential-support"]',
    prep: "const d = document.querySelector('[data-testid=\"split-potential-support\"]'); d.open = true; d.scrollIntoView({ block: 'center' })",
  },
  'split-more': {
    url: '/app/split',
    ready: '[data-testid="split-more"]',
    prep: "document.querySelectorAll('[data-testid=\"split-more\"] details').forEach((d) => (d.open = true)); document.querySelector('[data-testid=\"split-more\"]').scrollIntoView({ block: 'start' })",
    full: true,
  },
}
const STEP = {
  next: (page) => page.getByRole('button', { name: /^Next/ }).click(),
  skip: (page) => page.getByRole('button', { name: 'Skip' }).click(),
  // SP-UX-001 r2: the compact "Take the tour" card's button says "Start".
  start: (page) => page.getByRole('button', { name: 'Start', exact: true }).click(),
  tnext: (page) => page.locator('[data-testid="app-tour"]').getByRole('button', { name: 'Next' }).click(),
  notnow: (page) => page.getByRole('button', { name: 'Not now' }).click(),
}
// WIDTHS=360,390,768,1024,1280,1440 runs the responsive set; phones (under 900px) are touch devices.
const width = (w) =>
  w < 900 ? { label: String(w), viewport: { width: w, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true } : { label: String(w), viewport: { width: w, height: 900 }, deviceScaleFactor: 1 }
const WIDTHS = (process.env.WIDTHS || '390,1440').split(',').map((w) => width(Number(w)))

;(async () => {
  const browser = await chromium.launch()
  let failures = 0
  for (const w of WIDTHS) {
    const { label, ...opts } = w
    const context = await browser.newContext({ ...opts, reducedMotion: process.env.MOTION === 'full' ? 'no-preference' : 'reduce' })
    // SHOTS=all runs every scenario.
    for (const name of SHOTS[0] === 'all' ? Object.keys(SCREENS) : SHOTS) {
      const s = SCREENS[name]
      const page = await context.newPage()
      const errors = []
      page.on('pageerror', (e) => errors.push(String(e)))
      await page.goto(BASE + s.url)
      await page.waitForSelector(s.ready, { timeout: 15000 }).catch(() => errors.push(`not ready: ${s.ready}`))
      await page.waitForLoadState('networkidle').catch(() => {})
      if (s.prep) await page.evaluate(s.prep)
      await page.waitForTimeout(700)
      for (const step of s.steps ?? []) {
        await STEP[step](page).catch((e) => errors.push(`step ${step}: ${String(e).slice(0, 120)}`))
        await page.waitForTimeout(250)
      }
      if (s.then) await page.waitForSelector(s.then, { timeout: 15000 }).catch(() => errors.push(`not ready: ${s.then}`))
      if (s.steps) await page.waitForTimeout(500)
      if (s.act) {
        await s.act(page).catch((e) => errors.push(`act: ${String(e).slice(0, 160)}`))
        if (s.after) await page.waitForSelector(s.after, { timeout: 8000 }).catch(() => errors.push(`not shown: ${s.after}`))
        await page.waitForTimeout(500)
      }
      const wide = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)
      // UX-08: every rendered avatar box is square (within 0.5px).
      const crooked = await page.evaluate(() =>
        [...document.querySelectorAll('[data-avatar]')]
          .map((el) => el.getBoundingClientRect())
          .filter((r) => r.width > 0 && Math.abs(r.width - r.height) > 0.5)
          .map((r) => `${r.width.toFixed(1)}x${r.height.toFixed(1)}`),
      )
      if (crooked.length > 0) errors.push(`avatars not square: ${crooked.join(', ')}`)
      // UX-37: the default cover fills its band exactly (no layout of its own), is hidden from
      // assistive technology, and the picture overlaps the band's lower edge.
      const cover = await page.evaluate(() => {
        const band = document.querySelector('[data-testid="profile-cover-band"]')
        const svg = band?.querySelector('[data-testid="profile-cover"]')
        if (!band || !svg) return null
        const b = band.getBoundingClientRect()
        const s = svg.getBoundingClientRect()
        const problems = []
        if (Math.abs(b.width - s.width) > 0.5 || Math.abs(b.height - s.height) > 0.5) problems.push(`cover ${s.width}x${s.height} in band ${b.width}x${b.height}`)
        if (svg.getAttribute('aria-hidden') !== 'true') problems.push('cover not aria-hidden')
        const av = document.querySelector('[data-testid="profile-header"] [data-avatar]')?.getBoundingClientRect()
        if (av && !(av.top < b.bottom && av.bottom > b.bottom)) problems.push('picture does not overlap the cover edge')
        return problems.join(', ') || null
      })
      if (cover) errors.push(cover)
      // UX-21: the tour's card never covers the element it spotlights.
      const covered = await page.evaluate(() => {
        const s = document.querySelector('[data-testid="tour-spotlight"]')
        const d = document.querySelector('[data-testid="app-tour"]')
        if (!s || !d) return null
        const a = s.getBoundingClientRect()
        const b = d.getBoundingClientRect()
        const x = Math.min(a.right, b.right) - Math.max(a.left, b.left)
        const y = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)
        return x > 0 && y > 0 ? `${Math.round(x)}x${Math.round(y)}` : null
      })
      if (covered) errors.push(`the tour card covers the spotlight (${covered})`)
      // A close-up (`element`) photographs just that element, with a little room around it.
      if (s.element) {
        const box = await page.locator(s.element()).first().boundingBox()
        const pad = 12
        await page.screenshot({
          path: path.join(OUT, `${PREFIX}-${name}-${label}.png`),
          clip: { x: Math.max(0, box.x - pad), y: Math.max(0, box.y - pad), width: box.width + pad * 2, height: box.height + pad * 2 },
        })
      } else await page.screenshot({ path: path.join(OUT, `${PREFIX}-${name}-${label}.png`) })
      if (s.full) await page.screenshot({ path: path.join(OUT, `${PREFIX}-${name}-${label}-full.png`), fullPage: true })
      await page.addScriptTag({ content: AXE })
      const violations = await page.evaluate(async () => {
        // eslint-disable-next-line no-undef
        const r = await axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] } })
        return r.violations.map((v) => `${v.id} (${v.nodes.length}): ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}`)
      })
      const ok = errors.length === 0 && !wide && violations.length === 0
      if (!ok) failures++
      console.log(`${ok ? 'PASS' : 'FAIL'}  ${name} at ${label}${wide ? ' scrolls sideways;' : ''} ${errors.join('; ').slice(0, 300)}`)
      for (const v of violations) console.log(`      axe ${v}`)
      await page.close()
    }
    await context.close()
  }
  await browser.close()
  process.exit(failures > 0 ? 1 : 0)
})().catch((e) => {
  console.error(e)
  process.exit(1)
})
