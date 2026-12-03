// Logic of scripts/e2e/production-smoke.mjs, with a fake fetch: no network.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import {
  ABSENT_FUNCTIONS, DEPLOYED_FUNCTIONS, EXT_SWITCHES, MEMBER_PRODUCTION_REF, READ_RPCS, STAGING_REF, WAITLIST_REF,
  bundleProblems, bundleRefs, classifyRpc, featureProblems, findPublishableKey, functionProblem, headerProblems,
  metaContent, pageProblems, parseArgs, plan, rpcProblem, run, scriptPaths,
} from './e2e/production-smoke.mjs'

const COMMIT = 'abcdef1234567890abcdef1234567890abcdef12'
const page = (commit = COMMIT.slice(0, 7), extra = '') => `<!doctype html><html><head><meta charset="UTF-8" />
    <meta name="crevant-build" content="member-app" />
    <meta name="robots" content="noindex" />
    <meta name="splitpost-commit" content="${commit}" />
    <script type="module" crossorigin src="/assets/index-abc.js"></script>${extra}</head><body></body></html>`
const CSP = `default-src 'self'; connect-src 'self' https://${MEMBER_PRODUCTION_REF}.supabase.co; frame-ancestors 'none'`
const goodHeaders = new Map([['content-security-policy', CSP], ['x-content-type-options', 'nosniff'], ['x-frame-options', 'DENY']])
const BUNDLE = `const u="https://${MEMBER_PRODUCTION_REF}.supabase.co",k="sb_publishable_AbCdEf0123456789xyz";`
const extFeatures = (over = {}) => ({ ads: false, photos: true, rewards: false, ...Object.fromEntries(EXT_SWITCHES.map((s) => [s, false])), ...over })

function fakeFetch({ html = page(), headers = goodHeaders, bundle = BUNDLE, fnStatus = {}, rpc = {} } = {}) {
  const calls = []
  const res = (status, body, h = new Map()) => ({ status, headers: h, text: async () => (typeof body === 'string' ? body : JSON.stringify(body)) })
  const impl = async (url, init = {}) => {
    calls.push({ url, init })
    const u = new URL(url)
    if (u.hostname === 'app.example' && u.pathname === '/') return res(200, html, headers)
    if (u.hostname === 'app.example' && u.pathname.startsWith('/assets/')) return res(200, bundle)
    const fn = /^\/functions\/v1\/(.+)$/.exec(u.pathname)?.[1]
    if (fn) return res(fnStatus[fn] ?? (DEPLOYED_FUNCTIONS.includes(fn) ? 401 : 404), '')
    const r = /^\/rest\/v1\/rpc\/(.+)$/.exec(u.pathname)?.[1]
    if (r) {
      const a = rpc[r] ?? [404, { code: 'PGRST202', message: 'not found' }]
      return res(a[0], a[1])
    }
    return res(599, 'unexpected')
  }
  return { impl, calls }
}

test('project references come from config/supabase-projects.json', async () => {
  const { readFileSync } = await import('node:fs')
  const p = JSON.parse(readFileSync('config/supabase-projects.json', 'utf8'))
  assert.equal(MEMBER_PRODUCTION_REF, p.memberProduction.ref)
  assert.equal(STAGING_REF, p.staging.ref)
  assert.equal(WAITLIST_REF, p.production.ref)
})

test('arguments: phase required, commit and URL validated, token only from the environment', () => {
  assert.throws(() => parseArgs([]), /--phase/)
  assert.throws(() => parseArgs(['--phase', 'live']), /--phase/)
  assert.throws(() => parseArgs(['--phase', 'pre-database', '--expect-commit', 'xyz']), /hex/)
  assert.throws(() => parseArgs(['--phase', 'pre-database', '--base-url', 'http://app.splitpost.ca']), /https/)
  assert.throws(() => parseArgs(['--phase', 'pre-database', '--bogus']), /unknown/)
  assert.throws(() => parseArgs(['--phase']), /needs a value/)
  const o = parseArgs(['--phase', 'post-database', '--expect-commit', COMMIT.toUpperCase()], { SMOKE_ACCESS_TOKEN: 't' })
  assert.equal(o.baseUrl, 'https://app.splitpost.ca')
  assert.equal(o.expectCommit, COMMIT)
  assert.equal(o.token, 't')
  assert.equal(parseArgs(['--phase', 'pre-database']).token, null)
})

test('page: member build, noindex, commit pinned by prefix either way', () => {
  assert.equal(metaContent(page(), 'splitpost-commit'), COMMIT.slice(0, 7))
  assert.deepEqual(scriptPaths(page()), ['/assets/index-abc.js'])
  assert.deepEqual(pageProblems({ status: 200, html: page() }, { expectCommit: COMMIT }), [])
  assert.deepEqual(pageProblems({ status: 200, html: page() }, { expectCommit: COMMIT.slice(0, 7) }), [])
  assert.match(pageProblems({ status: 200, html: page('1234567') }, { expectCommit: COMMIT }).join(), /built from 1234567/)
  assert.match(pageProblems({ status: 200, html: page('local') }, {}).join(), /not a Vercel Git build/)
  assert.match(pageProblems({ status: 200, html: page().replace('member-app', 'public-site') }, {}).join(), /not a member app build/)
  assert.match(pageProblems({ status: 200, html: page().replace('noindex', 'index, follow') }, {}).join(), /noindex/)
  assert.deepEqual(pageProblems({ status: 503, html: '' }, {}), ['the app page answered 503, not 200'])
})

test('headers: CSP connects to member Production only, frame and sniffing protections', () => {
  assert.deepEqual(headerProblems(goodHeaders), [])
  assert.deepEqual(headerProblems({ 'content-security-policy': CSP, 'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY' }), [])
  assert.match(headerProblems(new Map([...goodHeaders, ['content-security-policy', CSP.replace(MEMBER_PRODUCTION_REF, STAGING_REF)]])).join(), /does not connect to member Production.*staging/)
  assert.match(headerProblems(new Map([...goodHeaders, ['content-security-policy', `${CSP} https://${WAITLIST_REF}.supabase.co`]])).join(), /waitlist/)
  assert.match(headerProblems(new Map([['content-security-policy', CSP]])).join(), /nosniff.*DENY/)
  assert.match(headerProblems(new Map()).join(), /no Content-Security-Policy/)
})

test('bundle: names member Production, never staging or the waitlist; the publishable key is found', () => {
  assert.deepEqual(bundleProblems(bundleRefs(BUNDLE)), [])
  assert.match(bundleProblems(bundleRefs(`${BUNDLE}${STAGING_REF}`)).join(), /staging/)
  assert.match(bundleProblems(bundleRefs(WAITLIST_REF)).join(), /member Production.*waitlist/)
  assert.equal(findPublishableKey(BUNDLE), 'sb_publishable_AbCdEf0123456789xyz')
  assert.equal(findPublishableKey('nothing'), null)
})

test('Edge Functions: avatar and post-media deployed and refusing; classify-posts, join-waitlist, waitlist-bridge absent', () => {
  for (const f of DEPLOYED_FUNCTIONS) {
    assert.equal(functionProblem(f, 401), null)
    assert.equal(functionProblem(f, 405), null)
    assert.match(functionProblem(f, 404), /not deployed/)
    assert.match(functionProblem(f, 502), /502/)
    assert.match(functionProblem(f, 200), /unauthenticated/)
  }
  for (const f of ABSENT_FUNCTIONS) {
    assert.equal(functionProblem(f, 404), null)
    assert.match(functionProblem(f, 401), /must not be deployed/)
  }
  assert.ok(ABSENT_FUNCTIONS.includes('classify-posts'))
  assert.match(functionProblem('other', 404), /not a known/)
})

test('rpc answers: present, missing (PGRST202) or error, by phase', () => {
  assert.equal(classifyRpc(200, {}), 'present')
  assert.equal(classifyRpc(404, { code: 'PGRST202' }), 'missing')
  assert.equal(classifyRpc(404, ''), 'missing')
  assert.equal(classifyRpc(401, { code: 'PGRST301' }), 'error')
  assert.equal(classifyRpc(405, { code: 'PGRST101' }), 'error')
  assert.equal(rpcProblem('app_taxonomy', 'post-database', 'pre-database', 404, { code: 'PGRST202' }), null)
  assert.match(rpcProblem('app_taxonomy', 'post-database', 'pre-database', 200, null), /present but should be missing/)
  assert.match(rpcProblem('app_taxonomy', 'post-database', 'post-database', 404, { code: 'PGRST202' }), /missing but should be present/)
  assert.equal(rpcProblem('app_official_account', 'post-official', 'post-database', 200, null), null)
  assert.match(rpcProblem('app_features', null, 'pre-database', 404, { code: 'PGRST202' }), /is missing/)
  assert.match(rpcProblem('app_features', null, 'pre-database', 500, { code: 'XX000' }), /failed \(500 XX000\)/)
})

test('switches: none named before the database, all twelve false after; ads never on', () => {
  const before = { ads: false, photos: true, rewards: false }
  assert.deepEqual(featureProblems(before, 'pre-database'), [])
  assert.deepEqual(featureProblems(before, 'post-official'), [])
  assert.match(featureProblems(extFeatures(), 'pre-database').join(), /before the SP-MVP-EXT-001 migrations/)
  assert.deepEqual(featureProblems(extFeatures(), 'post-database'), [])
  assert.equal(featureProblems(before, 'post-database').length, 12)
  assert.match(featureProblems(extFeatures({ clique_loyalty: true }), 'post-database').join(), /clique_loyalty is true/)
  assert.match(featureProblems(extFeatures({ ads: true }), 'post-database').join(), /ads is on/)
  assert.deepEqual(featureProblems(null, 'post-database'), ['app_features did not answer an object'])
  assert.equal(EXT_SWITCHES.length, 12)
})

test('run, post-database: every request is a GET, the token goes only to member Production, all pass', async () => {
  const rpc = Object.fromEntries(READ_RPCS.map(([fn]) => [fn, [200, fn === 'app_features' ? extFeatures() : {}]]))
  const { impl, calls } = fakeFetch({ rpc })
  const logs = []
  const r = await run({ baseUrl: 'https://app.example', phase: 'post-database', expectCommit: COMMIT, token: 'secret-token', key: null }, impl, (l) => logs.push(l))
  assert.deepEqual(r.failed, [])
  assert.ok(calls.every((c) => (c.init.method ?? 'GET') === 'GET'), 'only GET requests')
  for (const c of calls) {
    const auth = c.init.headers?.Authorization
    if (auth) assert.equal(new URL(c.url).hostname, `${MEMBER_PRODUCTION_REF}.supabase.co`)
  }
  assert.ok(calls.some((c) => c.init.headers?.apikey === 'sb_publishable_AbCdEf0123456789xyz'))
  assert.ok(!logs.join('\n').includes('secret-token'), 'the token is never printed')
})

test('run, pre-database: the new functions must still be missing; a deployed classify-posts fails', async () => {
  const rpc = { app_features: [200, { ads: false, photos: true, rewards: false }] }
  const ok = await run({ baseUrl: 'https://app.example', phase: 'pre-database', expectCommit: null, token: 't', key: null }, fakeFetch({ rpc }).impl, () => {})
  assert.deepEqual(ok.failed, [])
  const bad = await run({ baseUrl: 'https://app.example', phase: 'pre-database', expectCommit: null, token: null, key: null }, fakeFetch({ fnStatus: { 'classify-posts': 401 } }).impl, () => {})
  assert.deepEqual(bad.failed, ['function classify-posts: classify-posts must not be deployed to member Production (answered 401, expected 404)'])
})

test('run without a token skips the account checks and calls no rpc', async () => {
  const { impl, calls } = fakeFetch()
  const r = await run({ baseUrl: 'https://app.example', phase: 'post-database', expectCommit: null, token: null, key: null }, impl, () => {})
  assert.deepEqual(r.failed, [])
  assert.ok(!calls.some((c) => c.url.includes('/rest/v1/')))
})

test('plan and the CLI dry run touch no network', () => {
  const lines = plan({ baseUrl: 'https://app.splitpost.ca', phase: 'post-official', expectCommit: null, token: 'x' })
  assert.ok(lines.some((l) => l.includes('app_official_account') && l.endsWith('present')))
  assert.ok(lines.some((l) => l.includes('app_taxonomy') && l.endsWith('missing')))
  const out = execFileSync(process.execPath, ['scripts/e2e/production-smoke.mjs', '--phase', 'pre-database', '--dry-run'], { encoding: 'utf8', env: { PATH: process.env.PATH } })
  assert.match(out, /PLAN GET https:\/\/app\.splitpost\.ca\//)
  assert.match(out, /Founder account checks skipped/)
})
