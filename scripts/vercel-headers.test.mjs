// Tests for the security headers in vercel.json (apply to `main` Preview builds;
// the demo branch keeps its own vercel.json). Run with: node --test scripts/*.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const config = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'))
const headers = Object.fromEntries(config.headers.find((h) => h.source === '/(.*)').headers.map((h) => [h.key, h.value]))
const csp = Object.fromEntries(headers['Content-Security-Policy'].split(';').map((d) => d.trim().split(/\s+/)).map(([k, ...v]) => [k, v]))

test('the page may only talk to this site and the staging Supabase project', () => {
  assert.deepEqual(csp['connect-src'], ["'self'", 'https://kpudeppgokpjhvaqrprn.supabase.co'])
})

test('scripts only from this site and Cloudflare Turnstile; no inline or eval; no framing; no plugins', () => {
  // Turnstile (the waitlist's bot check) loads one script and one frame from
  // challenges.cloudflare.com. Nothing else outside the site may run or frame.
  assert.deepEqual(csp['script-src'], ["'self'", 'https://challenges.cloudflare.com'])
  assert.deepEqual(csp['frame-src'], ['https://challenges.cloudflare.com'])
  assert.deepEqual(csp['default-src'], ["'self'"])
  assert.equal(headers['Content-Security-Policy'].includes('unsafe-inline'), false)
  assert.equal(headers['Content-Security-Policy'].includes('unsafe-eval'), false)
  assert.deepEqual(csp['frame-ancestors'], ["'none'"])
  assert.deepEqual(csp['object-src'], ["'none'"])
  assert.deepEqual(csp['base-uri'], ["'self'"])
  assert.deepEqual(csp['form-action'], ["'self'"])
})

test('the earlier security headers are still present', () => {
  assert.equal(headers['X-Content-Type-Options'], 'nosniff')
  assert.equal(headers['X-Frame-Options'], 'DENY')
  assert.equal(headers['Referrer-Policy'], 'strict-origin-when-cross-origin')
})

const PRODUCTION_HOST = 'crevant-prototype.vercel.app'
/** Every page of the app (the one rewrite to index.html). */
const pages = config.rewrites.find((r) => r.destination === '/index.html')
const robotsRules = config.headers.filter((h) => h.headers.some((x) => x.key === 'X-Robots-Tag'))

test('every address except the production one is noindex (Previews, deployment addresses, anything else)', () => {
  const everywhereElse = robotsRules.find((h) => h.source === '/(.*)')
  assert.ok(everywhereElse, 'missing the catch-all noindex rule')
  assert.deepEqual(everywhereElse.missing, [{ type: 'host', value: PRODUCTION_HOST }])
  assert.equal(everywhereElse.has, undefined)
  assert.deepEqual(everywhereElse.headers, [{ key: 'X-Robots-Tag', value: 'noindex' }])
  // The security headers no longer carry X-Robots-Tag; robots is handled above.
  assert.equal(headers['X-Robots-Tag'], undefined)
})

test('on the production address, every path except exactly / and /join is noindex by header', async () => {
  const { headerNoindex } = await import('./vercel-robots.mjs')
  for (const p of ['/', '/join']) assert.equal(headerNoindex(PRODUCTION_HOST, p), false, p)
  for (const p of [
    '/tour', '/tour/discover', '/privacy', '/sign-in', '/forgot-password', '/auth/confirm', '/app', '/app/account',
    '/request-invite', '/xyz', '/join/', '/join/creator', '/JOIN', '/index.html', '/robots.txt', '/a/b/c',
  ]) {
    assert.equal(headerNoindex(PRODUCTION_HOST, p), true, p)
  }
  // Every other address (Previews, deployment URLs) is noindex on every path, / and /join included.
  for (const host of ['crevant-prototype-git-claude-public-launch-prep-crevant.vercel.app', 'crevant-prototype-abc123-crevant.vercel.app', 'localhost']) {
    for (const p of ['/', '/join', '/tour', '/privacy', '/xyz']) assert.equal(headerNoindex(host, p), true, `${host}${p}`)
  }
})

test('the robots header rules are exactly two, and nothing ever sends an "index" header', () => {
  assert.deepEqual(robotsRules.map((h) => [h.source, h.has ?? null, h.missing ?? null]), [
    ['/(.*)', null, [{ type: 'host', value: PRODUCTION_HOST }]],
    ['/((?!join$).+)', [{ type: 'host', value: PRODUCTION_HOST }], null],
  ])
  assert.equal(config.headers.some((h) => h.headers.some((x) => x.key === 'X-Robots-Tag' && x.value !== 'noindex')), false)
  // The same source style as the existing rewrite, which Vercel already serves.
  assert.equal(pages.source, '/((?!media/|assets/|favicon).*)')
})

// The security headers come as exactly three rules, split by host:
// www.splitpost.ca (the public site in the splitpost project) may only talk to
// the Production (waitlist) Supabase project; app.splitpost.ca (the member
// app's Production address) only to the member Production project, and to no
// Supabase project at all until that is configured; every other address
// (Previews, the demo project, local tests) only to staging. Never two
// projects, and never crossed. This is defence in depth: the build checks
// (check-supabase-target, the bundle checks) are the boundary on their own.
const SITE_HOST = 'www.splitpost.ca'
const APP_HOST = 'app.splitpost.ca'
const STAGING = 'https://kpudeppgokpjhvaqrprn.supabase.co'
const PRODUCTION = 'https://hmrliwoychnqrbbydorg.supabase.co'
const PROJECT_REFS = JSON.parse(readFileSync(new URL('../config/supabase-projects.json', import.meta.url), 'utf8'))
const MEMBER = PROJECT_REFS.memberProduction?.ref ? [`https://${PROJECT_REFS.memberProduction.ref}.supabase.co`] : []
const securityRules = config.headers.filter((h) => h.headers.some((x) => x.key === 'Content-Security-Policy'))
const cspOf = (rule) => Object.fromEntries(rule.headers.find((x) => x.key === 'Content-Security-Policy').value.split(';').map((d) => d.trim().split(/\s+/)).map(([k, ...v]) => [k, v]))
// Vercel's documented matching: every "has" condition must match, and no "missing" one may.
const rulesFor = (host) => securityRules.filter((r) => (!r.has || r.has.every((c) => c.type === 'host' && c.value === host)) && (!r.missing || !r.missing.some((c) => c.type === 'host' && c.value === host)))

test('three security rules: www.splitpost.ca, app.splitpost.ca, and everything else', () => {
  assert.deepEqual(securityRules.map((h) => [h.source, h.has ?? null, h.missing ?? null]), [
    ['/(.*)', null, [{ type: 'host', value: SITE_HOST }, { type: 'host', value: APP_HOST }]],
    ['/(.*)', [{ type: 'host', value: SITE_HOST }], null],
    ['/(.*)', [{ type: 'host', value: APP_HOST }], null],
  ])
})

test('exactly one security rule applies to each address, and the app.splitpost.ca rule applies to no other', () => {
  const [elsewhere, site, app] = securityRules
  assert.deepEqual(rulesFor(SITE_HOST), [site])
  assert.deepEqual(rulesFor(APP_HOST), [app])
  for (const host of [
    'splitpost-app-git-claude-pilot-membership-integration-crevant.vercel.app', 'splitpost-app-abc123-crevant.vercel.app',
    'splitpost-git-main-crevant.vercel.app', 'crevant-prototype.vercel.app', 'crevant-prototype-git-x-crevant.vercel.app',
    'localhost', 'splitpost.ca', 'app.splitpost.ca.evil.example', 'staging-app.splitpost.ca',
  ]) {
    assert.deepEqual(rulesFor(host), [elsewhere], host)
  }
})

test('www.splitpost.ca may talk only to the Production (waitlist) project and Previews only to staging (unchanged); app.splitpost.ca only to the member project, once configured', () => {
  const [elsewhere, site, app] = securityRules
  assert.deepEqual(cspOf(elsewhere)['connect-src'], ["'self'", STAGING])
  assert.deepEqual(cspOf(site)['connect-src'], ["'self'", PRODUCTION])
  assert.deepEqual(cspOf(app)['connect-src'], ["'self'", ...MEMBER])
  if (!MEMBER.length) assert.equal(cspOf(app)['connect-src'].some((x) => x.includes('supabase')), false, 'no Supabase host until the member project is configured')
  for (const rule of securityRules) {
    const value = rule.headers.find((x) => x.key === 'Content-Security-Policy').value
    const projects = [STAGING, PRODUCTION, ...MEMBER].filter((p) => value.includes(p))
    assert.ok(projects.length <= 1, 'a policy must never allow two projects')
  }
  const appValue = app.headers.find((x) => x.key === 'Content-Security-Policy').value
  assert.equal(appValue.includes(STAGING) || appValue.includes(PRODUCTION), false, 'app.splitpost.ca never reaches staging or the waitlist project')
})

test('the three rules are otherwise identical: the same policy apart from connect-src, img-src and media-src, the same other headers apart from the approved camera and microphone difference', () => {
  const [elsewhere, site, app] = securityRules
  // Profile pictures and photos (Builds 5.2b, 5.3): the member app loads
  // images from its own project. Previews: staging; app.splitpost.ca: the
  // member project (none until configured). www.splitpost.ca is unchanged.
  assert.deepEqual(cspOf(elsewhere)['img-src'], ["'self'", 'data:', 'blob:', STAGING])
  assert.deepEqual(cspOf(site)['img-src'], ["'self'", 'data:', 'blob:'])
  assert.deepEqual(cspOf(app)['img-src'], ["'self'", 'data:', 'blob:', ...MEMBER])
  // Video posts (20261213000000) stream from signed Storage links. Previews: staging. app.splitpost.ca: the member
  // project, since the video release decision (20261220000000, Nov 27): without it every member video is blocked by
  // the browser and the player stays blank. www.splitpost.ca has no video and is unchanged.
  assert.deepEqual(cspOf(elsewhere)['media-src'], ["'self'", 'blob:', STAGING])
  assert.deepEqual(cspOf(site)['media-src'], ["'self'", 'blob:'])
  assert.deepEqual(cspOf(app)['media-src'], ["'self'", 'blob:', ...MEMBER])
  const without = (rule) => ({ ...cspOf(rule), 'connect-src': null, 'img-src': null, 'media-src': null })
  assert.deepEqual(without(site), without(elsewhere))
  assert.deepEqual(without(app), without(elsewhere))
  // Every other header is identical, Permissions-Policy included once its approved camera and microphone entries are
  // set aside (checked on their own in the next test).
  const others = (rule) => rule.headers.filter((x) => x.key !== 'Content-Security-Policy').map((x) =>
    x.key === 'Permissions-Policy' ? { ...x, value: withoutCapture(x.value) } : x)
  assert.deepEqual(others(site), others(elsewhere))
  assert.deepEqual(others(app), others(elsewhere))
})

// Permissions-Policy as a map of feature to allowlist, e.g. { camera: '(self)', usb: '()' }.
const permissionsOf = (rule) => {
  const header = rule.headers.filter((x) => x.key === 'Permissions-Policy')
  assert.equal(header.length, 1, 'exactly one Permissions-Policy header per rule')
  return Object.fromEntries(header[0].value.split(',').map((d) => d.trim()).filter(Boolean).map((d) => {
    const at = d.indexOf('=')
    return [d.slice(0, at).trim(), d.slice(at + 1).trim()]
  }))
}
const CAPTURE = ['camera', 'microphone']
function withoutCapture(value) {
  return value.split(',').map((d) => d.trim()).filter((d) => !CAPTURE.includes(d.split('=')[0].trim())).join(', ')
}

test('camera and microphone (SP-PRODUCT-004 Capture): Staging, previews and app.splitpost.ca allow them for the site itself only; www.splitpost.ca still blocks them', () => {
  const [elsewhere, site, app] = securityRules
  // Staging and previews: first party only. Never * or another origin, so no embedded frame can use them.
  assert.equal(permissionsOf(elsewhere).camera, '(self)')
  assert.equal(permissionsOf(elsewhere).microphone, '(self)')
  // Member Production: the same first-party allowance (founder approval for the combined 004 release, Dec 16, 2026).
  assert.equal(permissionsOf(app).camera, '(self)')
  assert.equal(permissionsOf(app).microphone, '(self)')
  // (self) would also reach a same-origin frame, so wherever the camera is allowed no same-origin frame can load
  // (frame-src names only Cloudflare's check, never 'self' or a wildcard) and no page can be framed at all.
  for (const rule of [elsewhere, app]) {
    assert.deepEqual(cspOf(rule)['frame-src'], ['https://challenges.cloudflare.com'], `${rule.source}: frame-src`)
    assert.deepEqual(cspOf(rule)['frame-ancestors'], ["'none'"], `${rule.source}: frame-ancestors`)
  }
  // The public site has no camera and stays blocked.
  assert.equal(permissionsOf(site).camera, '()')
  assert.equal(permissionsOf(site).microphone, '()')
})

test('every other permission is blocked in all three rules, and none is ever opened to another origin', () => {
  for (const rule of securityRules) {
    const policy = permissionsOf(rule)
    for (const feature of ['geolocation', 'payment', 'usb']) assert.equal(policy[feature], '()', `${rule.source}: ${feature}`)
    for (const [feature, allow] of Object.entries(policy)) {
      assert.ok(allow === '()' || (allow === '(self)' && CAPTURE.includes(feature)), `${rule.source}: ${feature}=${allow}`)
    }
  }
})

test('the projects in the policy are the ones in config/supabase-projects.json, once recorded', () => {
  if (PROJECT_REFS.production?.ref) assert.equal(PRODUCTION, `https://${PROJECT_REFS.production.ref}.supabase.co`)
  assert.equal(STAGING, `https://${PROJECT_REFS.staging.ref}.supabase.co`)
  // The member Production project is recorded: app.splitpost.ca reaches exactly it.
  assert.match(PROJECT_REFS.memberProduction.ref, /^[a-z]{20}$/)
  assert.deepEqual(MEMBER, [`https://${PROJECT_REFS.memberProduction.ref}.supabase.co`])
})

// The homepage pictures (founder decision Dec 29: a public Supabase bucket, never the repository). The site
// requests /media/site/<version>/<file>.webp from itself; these two rules forward only that, only to the public
// site-media bucket, and only to one project per host: www.splitpost.ca to Production (waitlist), Previews to
// Staging, app.splitpost.ca to neither. The security headers stay unchanged (img-src 'self').
test('forwards homepage pictures to one public bucket per host, and nothing else', () => {
  const PICTURE_SOURCE = '/media/site/:version(v\\d{1,3})/:file([a-z0-9-]{1,60}\\.webp)'
  const bucket = (project) => `${project}/storage/v1/object/public/site-media/:version/:file`
  const forwards = config.rewrites.filter((r) => /^https?:/.test(r.destination))
  assert.deepEqual(forwards, [
    { source: PICTURE_SOURCE, has: [{ type: 'host', value: SITE_HOST }], destination: bucket(PRODUCTION) },
    { source: PICTURE_SOURCE, missing: [{ type: 'host', value: SITE_HOST }, { type: 'host', value: APP_HOST }], destination: bucket(STAGING) },
  ])
  // The page router never takes these paths, and the forwarding comes after it, so it can never shadow a page.
  // (Before it, only shared posts' link readers: scripts/link-preview.test.mjs.)
  assert.deepEqual(config.rewrites.slice(0, 2).map((r) => r.destination), ['/api/link-preview?id=:id', '/index.html'])
  assert.ok(!new RegExp(`^${pages.source}$`).test('/media/site/v1/a-480.webp'))
  for (const rule of securityRules) assert.deepEqual(cspOf(rule)['img-src'].slice(0, 3), ["'self'", 'data:', 'blob:'])
  assert.deepEqual(cspOf(securityRules[1])['img-src'], ["'self'", 'data:', 'blob:'])
})
