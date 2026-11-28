// Design screenshots for UX-004-04 (one consolidated member profile): your own
// profile and another member's, at 1440 px and 390 px, deviceScaleFactor 2.
// TEST ONLY, against a LOCAL Supabase (as the e2e journeys; never a hosted
// project): the members, their bio, link in bio, follows, Clique, Active
// supporter and text posts are real rows created through the app's own RPCs.
// Photo and video media need the post-media Edge Function, so, as a mock
// harness, three posts are given media in the browser only (the post list
// response and the media links are answered here with sample images). Sample
// people and content.
//
// Run with the local stack up and the app built against it and served:
//   APP_URL=http://127.0.0.1:4176 API_URL=… DB_URL=… SERVICE_ROLE_KEY=… PUBLISHABLE_KEY=… \
//     node scripts/design/ux004-profile-shots.cjs docs/design/ux-004/profile
const { chromium } = require('playwright')
const { execFileSync } = require('node:child_process')
const { mkdirSync } = require('node:fs')
const path = require('node:path')

const env = (k) => {
  const v = process.env[k]
  if (!v) throw new Error(`Missing ${k}`)
  return v
}
const APP = env('APP_URL')
const API = env('API_URL')
const DB = env('DB_URL')
const SERVICE = env('SERVICE_ROLE_KEY')
const PUB = env('PUBLISHABLE_KEY')
if (!/^http:\/\/(127\.0\.0\.1|localhost):/.test(API)) throw new Error('Refusing: not a local Supabase')
const OUT = path.resolve(process.argv[2] || 'docs/design/ux-004/profile')
mkdirSync(OUT, { recursive: true })

const PASSWORD = 'Profile-Shots-42-pass'
const RUN = String(Date.now()).slice(-5)
const sql = (q) => execFileSync('psql', [DB, '-v', 'ON_ERROR_STOP=1', '-qAt', '-c', q]).toString().trim()
const admin = { apikey: SERVICE, Authorization: `Bearer ${SERVICE}`, 'Content-Type': 'application/json' }

async function member(tag, username, name) {
  const email = `shots-${tag}-${RUN}@example.test`
  const r = await fetch(`${API}/auth/v1/admin/users`, { method: 'POST', headers: admin, body: JSON.stringify({ email, password: PASSWORD, email_confirm: true }) })
  const body = await r.json()
  if (!r.ok) throw new Error(`could not create ${tag}: ${JSON.stringify(body)}`)
  sql(`update public.profiles set username = '${username}', display_name = '${name}' where id = '${body.id}'`)
  sql(`select ops.grant_member_access('${body.id}', 'tester', 'ux004-profile-shots')`)
  const t = await fetch(`${API}/auth/v1/token?grant_type=password`, { method: 'POST', headers: { apikey: PUB, 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: PASSWORD }) })
  const token = (await t.json()).access_token
  return { id: body.id, email, username, name, token }
}
async function rpc(token, fn, args = {}) {
  const r = await fetch(`${API}/rest/v1/rpc/${fn}`, { method: 'POST', headers: { apikey: PUB, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(args) })
  const text = await r.text()
  if (!r.ok) throw new Error(`${fn}: ${r.status} ${text}`)
  return text ? JSON.parse(text) : null
}
const details = (m, bio, followReason, topics) => rpc(m.token, 'app_set_profile_details', { p_identity: null, p_bio: bio, p_follow_reason: followReason, p_topics: topics })

;(async () => {
  const mia = await member('mia', `miarivers${RUN}`, 'Mia Rivers')
  const theo = await member('theo', `theopark${RUN}`, 'Theo Park')
  const fans = []
  for (const [i, name] of ['Ada Lin', 'Bea Cole', 'Cal Ortiz', 'Dee Hart'].entries()) fans.push(await member(`f${i}`, `fan${i}x${RUN}`, name))
  await details(mia, 'Home cook sharing 20-minute dinners from Toronto.', 'A new budget recipe every week.', ['food', 'money', 'wellness'])
  await rpc(mia.token, 'app_set_my_website', { p_url: 'https://miarivers.example.com/recipes' })
  await details(theo, 'Street photographer. Film, light and long walks.', 'Photo walks and the stories behind them.', ['art', 'film'])
  await rpc(theo.token, 'app_set_my_website', { p_url: 'https://theopark.example.org' })
  for (const f of fans) await details(f, null, null, [])

  const posts = { mia: [], theo: [] }
  for (const body of [
    'Five pantry staples that make every weeknight dinner faster.',
    'Photo: tonight’s lemon orzo',
    'One-pan chickpea curry, start to finish.',
    'What I spend on groceries in a week, honestly.',
    'Photo: market haul',
  ])
    posts.mia.push(await rpc(mia.token, 'app_create_post', { p_body: body }))
  for (const body of ['Photo: morning light on Queen St', 'Why I still shoot on film.', 'A short walk through Kensington Market.', 'Photo: the corner café', 'Three settings I use for night streets.', 'Photo: rain on the streetcar'])
    posts.theo.push(await rpc(theo.token, 'app_create_post', { p_body: body }))

  // Real relationships: everyone follows both; two keep each in their Clique; one saves a post (an Active Supporter).
  for (const f of fans) {
    await rpc(f.token, 'app_follow', { p_creator: mia.id, p_source: 'discover' })
    await rpc(f.token, 'app_follow', { p_creator: theo.id, p_source: 'discover' })
  }
  for (const f of fans.slice(0, 2)) {
    await rpc(f.token, 'app_clique_add', { p_creator: mia.id })
    await rpc(f.token, 'app_clique_add', { p_creator: theo.id })
  }
  await rpc(fans[0].token, 'app_save', { p_post: posts.mia[0] })
  await rpc(fans[1].token, 'app_save', { p_post: posts.theo[1] })
  await rpc(mia.token, 'app_follow', { p_creator: theo.id, p_source: 'discover' })
  await rpc(theo.token, 'app_follow', { p_creator: mia.id, p_source: 'profile' })

  // The mock media: which posts show a photo or a video in the grid.
  const media = new Map([
    [posts.mia[1], { kind: 'photo', width: 1200, height: 1200, description: 'A bowl of lemon orzo' }],
    [posts.mia[2], { kind: 'video', width: 720, height: 1280, description: null, duration_ms: 42000, poster: true }],
    [posts.mia[4], { kind: 'photo', width: 1200, height: 1200, description: 'Vegetables at a market' }],
    [posts.theo[0], { kind: 'photo', width: 1200, height: 1200, description: 'Morning light on a street' }],
    [posts.theo[2], { kind: 'video', width: 1280, height: 720, description: null, duration_ms: 95000, poster: true }],
    [posts.theo[3], { kind: 'photo', width: 1200, height: 1200, description: 'A corner café' }],
    [posts.theo[5], { kind: 'photo', width: 1200, height: 1200, description: 'Rain on a streetcar' }],
  ])
  const palette = ['#e9a46a', '#7fb8a8', '#5b78c7', '#d8b36a', '#c7766a', '#8fa6d8', '#6aa0c7']
  const avatars = { [mia.id]: '#c98a5a', [theo.id]: '#4c6fb5' }

  const browser = await chromium.launch({
    args: ['--disable-features=LocalNetworkAccessChecks,BlockInsecurePrivateNetworkRequests,PrivateNetworkAccessSendPreflights'],
  })
  // A sample picture: a soft gradient with a few shapes, as SVG (no real photos).
  const picture = (i) => {
    const c = palette[i % palette.length]
    return `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="600" viewBox="0 0 600 600"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${c}"/><stop offset="1" stop-color="#1b2430" stop-opacity="0.55"/></linearGradient></defs><rect width="600" height="600" fill="url(#g)"/><circle cx="${180 + i * 37}" cy="${220 + (i % 3) * 40}" r="120" fill="#fff" fill-opacity="0.22"/><rect x="60" y="400" width="480" height="120" rx="60" fill="#fff" fill-opacity="0.16"/></svg>`
  }
  const portrait = (color) =>
    `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400" viewBox="0 0 400 400"><rect width="400" height="400" fill="${color}"/><circle cx="200" cy="160" r="78" fill="#fff" fill-opacity="0.85"/><ellipse cx="200" cy="380" rx="150" ry="120" fill="#fff" fill-opacity="0.85"/></svg>`
  const ids = [...media.keys()]

  async function shoot(who, route, name) {
    for (const [width, height, label] of [
      [1440, 1100, 'desktop'],
      [390, 844, 'mobile'],
    ]) {
      const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2 })
      // Skip the one-time welcome and tour for the signed-in member.
      await ctx.addInitScript((id) => {
        try {
          localStorage.setItem(`splitpost.welcome.${id}`, 'seen')
          localStorage.setItem(`splitpost.tour.${id}`, 'seen')
        } catch {}
      }, who.id)
      await ctx.route(`${API}/rest/v1/rpc/app_member_posts_page`, async (r) => {
        const res = await r.fetch()
        const rows = await res.json()
        await r.fulfill({ response: res, json: rows.map((p) => (media.has(p.id) ? { ...p, media: media.get(p.id), body: p.body.replace(/^Photo: /, '') } : p)) })
      })
      await ctx.route(`${API}/functions/v1/post-media/links`, (r) => {
        const photos = Object.fromEntries((r.request().postDataJSON().ids || []).map((id) => [id, { feed: `/object/sign/post-photos/${id}-feed.svg`, full: `/object/sign/post-photos/${id}.svg` }]))
        return r.fulfill({ json: { photos } })
      })
      await ctx.route(`${API}/functions/v1/post-media/video-links`, (r) => {
        const videos = Object.fromEntries((r.request().postDataJSON().ids || []).map((id) => [id, { src: `/object/sign/post-videos/${id}.mp4`, poster: `/object/sign/post-videos/${id}-poster.svg` }]))
        return r.fulfill({ json: { videos } })
      })
      await ctx.route(`${API}/functions/v1/avatar/urls`, (r) => {
        const avs = Object.fromEntries((r.request().postDataJSON().ids || []).filter((id) => avatars[id]).map((id) => [id, { url: `/object/sign/avatars/${id}.svg`, updatedAt: '2026-11-28T00:00:00Z' }]))
        return r.fulfill({ json: { avatars: avs } })
      })
      await ctx.route(/\/storage\/v1\/object\/sign\/(post-photos|post-videos|avatars)\//, (r) => {
        const u = r.request().url()
        const id = (u.match(/\/([0-9a-f-]{36})/) || [])[1]
        if (u.includes('/avatars/')) return r.fulfill({ contentType: 'image/svg+xml', body: portrait(avatars[id] || '#888') })
        if (u.endsWith('.mp4')) return r.fulfill({ status: 404, body: '' })
        return r.fulfill({ contentType: 'image/svg+xml', body: picture(Math.max(0, ids.indexOf(id))) })
      })
      const page = await ctx.newPage()
      await page.goto(`${APP}/sign-in?next=%2Fapp`)
      await page.getByLabel('Email address', { exact: true }).fill(who.email)
      await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
      await page.getByRole('button', { name: 'Sign in' }).click()
      await page.waitForURL(`${APP}/app`)
      await page.getByRole('heading', { name: 'Home' }).waitFor()
      await page.goto(`${APP}${route}`)
      await page.getByTestId('profile-counts').waitFor()
      await page.getByTestId('post-tile').first().waitFor()
      await page.waitForLoadState('networkidle')
      await page.waitForTimeout(600)
      await page.screenshot({ path: path.join(OUT, `${name}-${label}.png`), fullPage: true })
      console.log(`saved ${name}-${label}.png`)
      await ctx.close()
    }
  }
  try {
    await shoot(mia, '/app/profile', 'own-profile')
    await shoot(mia, `/app/u/${theo.username}`, 'member-profile')
  } finally {
    await browser.close()
  }
})().catch((e) => {
  console.error(e)
  process.exit(1)
})
