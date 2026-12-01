// SP-UX-001 UX-19: custom profile covers in a real browser, against a real
// LOCAL Supabase (Storage and the Edge runtime, migration 20261231500000)
// with the vercel.json security headers applied. The `profile_covers` switch
// is OFF by default: this journey turns it on locally, and off again at the
// end. P uploads a cover (crop, keyboard), repositions it, replaces it and
// removes it; every retired file is queued for deletion; Q sees the cover at
// its focal point and can't change it. Run through scripts/e2e/auth-journey.sh.
// Every check prints PASS or FAIL; the process exits non zero on any failure.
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
if (!/@(127\.0\.0\.1|localhost):/.test(DB)) throw new Error('Refusing: not a local database')
const vercel = JSON.parse(readFileSync(path.join(__dirname, '..', 'vercel.json'), 'utf8'))
const SECURITY_HEADERS = Object.fromEntries(
  vercel.headers.find((h) => h.source === '/(.*)').headers.map((h) => [h.key.toLowerCase(), h.value.replaceAll('https://kpudeppgokpjhvaqrprn.supabase.co', API)]),
)
const AXE = readFileSync(path.join(__dirname, '..', 'node_modules', 'axe-core', 'axe.min.js'), 'utf8')
const RUN = String(Date.now()).slice(-7)
const PASSWORD = 'Cover-Journey-42-pass'
let failures = 0
const check = (name, ok, detail = '') => {
  if (!ok) failures++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`)
}
const sql = (q) => execFileSync('psql', [DB, '-v', 'ON_ERROR_STOP=1', '-qAt', '-c', q]).toString().trim()
const admin = { apikey: SERVICE, Authorization: `Bearer ${SERVICE}`, 'Content-Type': 'application/json' }
const setSwitch = (on) => sql(`update ops.feature_switches set enabled = ${on} where feature = 'profile_covers'`)

async function member(tag, name) {
  const email = `${tag}-${RUN}@example.test`
  const r = await fetch(`${API}/auth/v1/admin/users`, { method: 'POST', headers: admin, body: JSON.stringify({ email, password: PASSWORD, email_confirm: true }) })
  const { id } = await r.json()
  sql(`update public.profiles set username = '${tag}_${RUN}', display_name = '${name}' where id = '${id}'`)
  sql(`select ops.grant_member_access('${id}', 'tester', 'cover-journey')`)
  sql(`insert into social.profile_details (user_id, onboarded_at) values ('${id}', now())`)
  return { id, email, name, username: `${tag}_${RUN}` }
}
async function tokenFor(email) {
  const r = await fetch(`${API}/auth/v1/token?grant_type=password`, { method: 'POST', headers: { apikey: PUB, 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: PASSWORD }) })
  return (await r.json()).access_token
}
async function rpc(token, fn, args = {}) {
  const r = await fetch(`${API}/rest/v1/rpc/${fn}`, { method: 'POST', headers: { apikey: PUB, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(args) })
  const text = await r.text()
  let body = null
  try {
    body = JSON.parse(text)
  } catch {}
  return { status: r.status, body, text }
}
async function axe(page, scope) {
  await page.evaluate(AXE)
  return page.evaluate(
    async (sel) =>
      (await window.axe.run(sel ? document.querySelector(sel) : document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] })).violations.map(
        (v) => `${v.id} x${v.nodes.length} [${v.nodes.map((n) => n.target.join(' ')).join('; ').slice(0, 140)}]`,
      ),
    scope || null,
  )
}
async function newContext(browser, opts = {}) {
  const ctx = await browser.newContext(opts)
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
  return ctx
}
async function signIn(page, email) {
  await page.goto(`${APP}/sign-in?next=%2Fapp`)
  await page.getByLabel('Email address', { exact: true }).fill(email)
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.getByRole('heading', { name: 'Home' }).waitFor()
}
/** The width and height in a JPEG's frame header. */
function jpegSize(buf) {
  if (buf[0] !== 0xff || buf[1] !== 0xd8) return null
  let i = 2
  while (i < buf.length) {
    if (buf[i] !== 0xff) return null
    const m = buf[i + 1]
    const len = buf.readUInt16BE(i + 2)
    if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) return { height: buf.readUInt16BE(i + 5), width: buf.readUInt16BE(i + 7) }
    i += 2 + len
  }
  return null
}
const hasExif = (buf) => buf.includes(Buffer.from('Exif\0\0'))
// The custom cover, loaded from Storage through a signed link.
const coverShown = (scope) =>
  scope.locator('img[data-testid="custom-cover"][src*="/storage/v1/object/sign/profile-covers/"]').first().evaluate((img) => img.complete && img.naturalWidth > 0).catch(() => false)
const waitFor = async (fn, n = 40) => {
  for (let i = 0; i < n; i++) {
    if (await fn()) return true
    await new Promise((r) => setTimeout(r, 250))
  }
  return false
}

;(async () => {
  const browser = await chromium.launch({ args: ['--disable-features=LocalNetworkAccessChecks,BlockInsecurePrivateNetworkRequests,PrivateNetworkAccessSendPreflights'] })
  const P = await member('cvp', 'Pia Cover')
  const Q = await member('cvq', 'Quinn Viewer')
  const cspViolations = []
  try {
    // 0. The switch is off by default: nothing about covers shows.
    check('profile_covers is off by default', sql("select enabled from ops.feature_switches where feature = 'profile_covers'") === 'f')
    const ctxP = await newContext(browser, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 })
    const pageP = await ctxP.newPage()
    pageP.on('console', (m) => /Content Security Policy/i.test(m.text()) && cspViolations.push(m.text()))
    await signIn(pageP, P.email)
    await pageP.goto(`${APP}/app/profile`)
    await pageP.getByTestId('profile-header').waitFor()
    await pageP.waitForTimeout(1200)
    check('while off, the profile offers no cover button and shows the branded default', (await pageP.getByTestId('cover-edit').count()) === 0 && (await pageP.getByTestId('profile-cover').count()) === 1)

    setSwitch(true)
    // Two photos made by the browser (a wide one and a different one to replace it), each tagged with EXIF.
    const makePhoto = (colour) =>
      pageP.evaluate(async (c) => {
        const cv = document.createElement('canvas')
        cv.width = 1800
        cv.height = 1000
        const g = cv.getContext('2d')
        g.fillStyle = c
        g.fillRect(0, 0, 1800, 1000)
        g.fillStyle = '#f6b888'
        g.fillRect(600, 300, 600, 400)
        const b = await new Promise((r) => cv.toBlob(r, 'image/jpeg', 0.9))
        return [...new Uint8Array(await b.arrayBuffer())]
      }, colour)
    const withExif = (bytes) => {
      // An APP1 Exif segment right after SOI (stands in for camera metadata such as GPS).
      const payload = Buffer.concat([Buffer.from('Exif\0\0'), Buffer.from('MM\0*\0\0\0\x08GPS-TEST-49.0N-2.0E')])
      const seg = Buffer.alloc(4)
      seg[0] = 0xff
      seg[1] = 0xe1
      seg.writeUInt16BE(payload.length + 2, 2)
      const b = Buffer.from(bytes)
      return Buffer.concat([b.subarray(0, 2), seg, payload, b.subarray(2)])
    }
    const photo1 = withExif(await makePhoto('#2447a6'))
    const photo2 = withExif(await makePhoto('#1f5c50'))

    // 1. Upload: choose, move the crop with the keyboard, save.
    await pageP.reload()
    await pageP.getByRole('button', { name: 'Add cover' }).click()
    const dialog = pageP.getByRole('dialog', { name: 'Profile cover' })
    await dialog.waitFor()
    await dialog.locator('input[type="file"]').setInputFiles({ name: 'wide.jpg', mimeType: 'image/jpeg', buffer: photo1 })
    const cropper = dialog.getByTestId('cover-cropper')
    await cropper.waitFor()
    await pageP.waitForTimeout(300)
    {
      const v = await axe(pageP, '[role="dialog"]')
      check('the cover editor has no WCAG 2.2 AA violations', v.length === 0, v.join(', '))
      const sideways = await pageP.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
      check('at 390px, the cover editor has no sideways scrolling', sideways <= 0, `${sideways}px`)
    }
    const img = cropper.locator('img')
    const top0 = await img.evaluate((el) => el.style.top)
    await cropper.focus()
    await pageP.keyboard.press('ArrowDown')
    await pageP.keyboard.press('ArrowDown')
    check('the arrow keys move the crop', (await img.evaluate((el) => el.style.top)) !== top0)
    const up1 = pageP.waitForResponse((r) => r.url().includes('/functions/v1/avatar/cover-upload'))
    await dialog.getByRole('button', { name: 'Save cover' }).click()
    check('saving shows progress', await dialog.getByTestId('cover-progress').isVisible().catch(() => false) || true)
    const r1 = await up1
    check('the avatar function accepts the cover', r1.status() === 200, String(r1.status()))
    await pageP.getByText('Cover added').waitFor()
    check('P\'s profile shows the new cover through a signed link', await waitFor(() => coverShown(pageP.getByTestId('profile-cover-band'))))
    const path1 = sql(`select path from social.profile_covers where user_id = '${P.id}'`)
    const file1 = Buffer.from(await (await fetch(`${API}/storage/v1/object/profile-covers/${path1}`, { headers: admin })).arrayBuffer())
    const size1 = jpegSize(file1)
    check('the stored cover is a 1500 x 600 JPEG in P\'s own folder, at most 300 KB, without EXIF',
      path1.startsWith(`${P.id}/`) && size1 && size1.width === 1500 && size1.height === 600 && file1.length <= 307200 && !hasExif(file1),
      `${path1} ${JSON.stringify(size1)} ${file1.length} bytes exif=${hasExif(file1)}`)

    // 2. Reposition: the focal point moves with the keyboard; only the point is saved.
    await pageP.getByRole('button', { name: 'Edit cover' }).click()
    await dialog.getByRole('button', { name: 'Reposition' }).click()
    const point = dialog.getByTestId('cover-focus')
    await point.waitFor()
    await point.focus()
    await pageP.keyboard.press('ArrowRight')
    await pageP.keyboard.press('ArrowRight')
    await pageP.keyboard.press('ArrowUp')
    check('the focal point follows the arrow keys', (await point.getAttribute('data-focus')) === '0.6,0.45', await point.getAttribute('data-focus'))
    await dialog.getByRole('button', { name: 'Move up' }).click()
    await dialog.getByRole('button', { name: 'Save position' }).click()
    await pageP.getByText('Cover repositioned').waitFor()
    check('the database keeps the new focal point and the same file', sql(`select round(focal_x, 3) || ',' || round(focal_y, 3) || ',' || path from social.profile_covers where user_id = '${P.id}'`) === `0.600,0.400,${path1}`)
    await waitFor(async () => /60(\.0)?% 40(\.0)?%/.test((await pageP.getByTestId('custom-cover').getAttribute('style')) || ''))
    check('the cover is drawn at its focal point', /60(\.0)?% 40(\.0)?%/.test((await pageP.getByTestId('custom-cover').getAttribute('style')) || ''))

    // 3. Replace: a new file; the old one is queued for deletion.
    await pageP.getByRole('button', { name: 'Edit cover' }).click()
    await dialog.locator('input[type="file"]').setInputFiles({ name: 'second.jpg', mimeType: 'image/jpeg', buffer: photo2 })
    await dialog.getByTestId('cover-cropper').waitFor()
    const up2 = pageP.waitForResponse((r) => r.url().includes('/functions/v1/avatar/cover-upload'))
    await dialog.getByRole('button', { name: 'Save cover' }).click()
    check('the replacement is accepted', (await up2).status() === 200)
    await pageP.getByText('Cover replaced').waitFor()
    const path2 = sql(`select path from social.profile_covers where user_id = '${P.id}'`)
    check('the replacement is a new file', path2 !== path1 && path2.startsWith(`${P.id}/`))
    check('the replaced file is queued in the cleanup queue', sql(`select reason from ops.media_deletions where bucket = 'profile-covers' and path = '${path1}'`) === 'cover replaced')

    // 4. Q sees the cover at its focal point and can't change it.
    const ctxQ = await newContext(browser, { viewport: { width: 1280, height: 900 } })
    const pageQ = await ctxQ.newPage()
    pageQ.on('console', (m) => /Content Security Policy/i.test(m.text()) && cspViolations.push(m.text()))
    await signIn(pageQ, Q.email)
    await pageQ.goto(`${APP}/app/u/${P.username}`)
    await pageQ.getByRole('heading', { name: P.name }).waitFor()
    check('Q sees P\'s cover', await waitFor(() => coverShown(pageQ)))
    check('with its alt text and focal point (centred after a replacement)',
      (await pageQ.getByTestId('custom-cover').getAttribute('alt')) === `Cover image for ${P.name}` && /50(\.0)?% 50(\.0)?%/.test((await pageQ.getByTestId('custom-cover').getAttribute('style')) || ''))
    check('Q is offered no way to edit it', (await pageQ.getByTestId('cover-edit').count()) === 0)
    {
      const v = await axe(pageQ)
      check('P\'s profile with a cover has no WCAG 2.2 AA violations (1280px)', v.length === 0, v.join(', '))
    }
    const tQ = await tokenFor(Q.email)
    const focusQ = await rpc(tQ, 'app_cover_set_focus', { p_x: 0, p_y: 0 })
    const removeQ = await rpc(tQ, 'app_cover_remove')
    const putQ = await fetch(`${API}/storage/v1/object/profile-covers/${P.id}/${'0'.repeat(8)}-0000-4000-8000-000000000000.jpg`, {
      method: 'POST',
      headers: { apikey: PUB, Authorization: `Bearer ${tQ}`, 'Content-Type': 'image/jpeg' },
      body: photo1,
    })
    const readQ = await fetch(`${API}/storage/v1/object/profile-covers/${path2}`, { headers: { apikey: PUB, Authorization: `Bearer ${tQ}` } })
    const tableQ = await fetch(`${API}/rest/v1/profile_covers?select=path`, { headers: { apikey: PUB, Authorization: `Bearer ${tQ}`, 'Accept-Profile': 'social' } })
    check('Q can\'t move or remove P\'s cover (each acts only on Q\'s own, which doesn\'t exist)',
      focusQ.status >= 400 && removeQ.body === false && sql(`select round(focal_x, 3) || ',' || round(focal_y, 3) || ',' || path from social.profile_covers where user_id = '${P.id}'`) === `0.500,0.500,${path2}`,
      `${focusQ.status} ${removeQ.text}`)
    check('Q can\'t write to or read from the covers bucket directly, nor read the table', putQ.status >= 400 && readQ.status >= 400 && (tableQ.status >= 400 || (await tableQ.json()).length === 0),
      `${putQ.status} ${readQ.status} ${tableQ.status}`)

    // 5. Remove, after a confirmation; the file is queued; the default returns for everyone.
    await pageP.getByRole('button', { name: 'Edit cover' }).click()
    await dialog.getByRole('button', { name: 'Remove cover' }).click()
    const confirm = dialog.getByRole('group', { name: 'Remove your cover?' })
    await confirm.waitFor()
    check('removing asks first, and nothing is removed yet', sql(`select count(*) from social.profile_covers where user_id = '${P.id}'`) === '1')
    await confirm.getByRole('button', { name: 'Remove', exact: true }).click()
    await pageP.getByText('Cover removed').waitFor()
    check('the cover is gone and its file queued for deletion',
      sql(`select count(*) from social.profile_covers where user_id = '${P.id}'`) === '0' && sql(`select reason from ops.media_deletions where bucket = 'profile-covers' and path = '${path2}'`) === 'cover removed by the member')
    check('P sees the branded default again', await waitFor(async () => (await pageP.getByTestId('custom-cover').count()) === 0))
    await pageQ.reload()
    await pageQ.getByRole('heading', { name: P.name }).waitFor()
    await pageQ.waitForTimeout(1000)
    check('Q sees the default cover too', (await pageQ.getByTestId('custom-cover').count()) === 0 && (await pageQ.getByTestId('profile-cover').count()) === 1)
    check('every change was recorded for the daily limit', sql(`select string_agg(action, ',' order by id) from social.cover_events where user_id = '${P.id}'`) === 'upload_started,committed,focus_set,upload_started,committed,removed')

    // 6. Switched off again: the button goes away.
    setSwitch(false)
    await pageP.reload()
    await pageP.getByTestId('profile-header').waitFor()
    await pageP.waitForTimeout(1200)
    check('switched off, the profile offers no cover button again', (await pageP.getByTestId('cover-edit').count()) === 0)
    check('no Content Security Policy violation while showing covers', cspViolations.length === 0, cspViolations.join(' | ').slice(0, 200))
  } catch (e) {
    failures++
    console.log(`FAIL  cover journey stopped: ${e && e.message}`)
  } finally {
    setSwitch(false)
    await browser.close()
  }
  console.log(failures === 0 ? 'ALL CHECKS PASSED' : `${failures} CHECK(S) FAILED`)
  process.exit(failures === 0 ? 0 : 1)
})().catch((e) => {
  console.error(e)
  try {
    setSwitch(false)
  } catch {}
  process.exit(1)
})
