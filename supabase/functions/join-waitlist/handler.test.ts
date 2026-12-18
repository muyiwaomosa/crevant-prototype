import { describe, expect, it, vi } from 'vitest'
import { cachedHealthCheck, clientIpFor, clientIpFrom, handleJoin, parseClientAddressMode, parseTrustedHops, rateKeysFor, rateKeysForMode, toPayload, verifyWithCloudflare, type JoinDeps } from './handler'
import { checkDatabaseTarget, databaseOptions, submitWithDatabase, type Sql } from './db'

const ORIGIN = 'https://crevant.example'
const SALT = 's'.repeat(32)
const KEYS = { emailKey: 'e'.repeat(64), clientKey: 'c'.repeat(64) }
const valid = {
  email: '  Maya@Example.com ',
  country: 'ca',
  participation: 'creating',
  contentInterests: ['music', 'books', 'music'],
  motivation: '  I make music videos\nand want my fans to share in it. ',
  feedbackWilling: 'yes',
  platform: 'youtube',
  audienceSize: '10k_50k',
  publishingFrequency: 'weekly',
  creatorProfileUrl: 'https://YouTube.com/@maya',
  heardVia: 'creator',
  source: 'instagram',
  ageConfirmed: true,
  waitlistConsent: true,
  noticeVersion: 'notice-2026-11',
  turnstileToken: 'tok',
  website: '',
}
const supporter = {
  ...valid,
  participation: 'supporting',
  platform: undefined,
  audienceSize: undefined,
  publishingFrequency: undefined,
  creatorProfileUrl: undefined,
}

function deps(over: Partial<JoinDeps> = {}): JoinDeps {
  return {
    enabled: true,
    allowedOrigins: [ORIGIN],
    allowedHostnames: ['crevant.example'],
    verifyTurnstile: vi.fn(async () => ({ success: true, hostname: 'crevant.example', action: 'join' })),
    rateKeys: vi.fn(async () => KEYS),
    submit: vi.fn(async () => 'ok' as const),
    previewInvite: vi.fn(async () => ({ status: 'ok', invite: 'valid', name: 'Priya Raman' })),
    databaseReachable: vi.fn(async () => true),
    ...over,
  }
}
const post = (body: unknown, extra: Partial<Parameters<typeof handleJoin>[0]> = {}) => ({
  method: 'POST',
  origin: ORIGIN,
  contentType: 'application/json',
  body: typeof body === 'string' ? body : JSON.stringify(body),
  ip: '203.0.113.7',
  ...extra,
})
const state = (o: { body: string }) => JSON.parse(o.body).status

describe('join-waitlist handler', () => {
  it('accepts a valid submission and passes normalised values and salted keys to the database', async () => {
    const d = deps()
    const out = await handleJoin(post(valid), d)
    expect([out.status, state(out)]).toEqual([200, 'ok'])
    expect(out.headers['Access-Control-Allow-Origin']).toBe(ORIGIN)
    expect(d.rateKeys).toHaveBeenCalledWith('maya@example.com', '203.0.113.7')
    expect(d.submit).toHaveBeenCalledWith({
      email: 'maya@example.com',
      country: 'CA',
      participation: 'creating',
      contentInterests: ['books', 'music'],
      motivation: 'I make music videos and want my fans to share in it.',
      feedbackWilling: 'yes',
      platform: 'youtube',
      audienceSize: '10k_50k',
      publishingFrequency: 'weekly',
      creatorProfileUrl: 'https://youtube.com/@maya',
      heardVia: 'creator',
      source: 'instagram',
      ageConfirmed: true,
      waitlistConsent: true,
      noticeVersion: 'notice-2026-11',
      creatorRef: null,
      ...KEYS,
    })
  })

  it('accepts a supporter without creator answers, and an explorer with some or none', async () => {
    for (const ok of [supporter, { ...supporter, participation: 'exploring' }, { ...supporter, participation: 'exploring', platform: 'tiktok' }, { ...supporter, heardVia: '' }]) {
      const d = deps()
      expect(state(await handleJoin(post(ok), d)), JSON.stringify(ok)).toBe('ok')
      expect(d.submit).toHaveBeenCalledTimes(1)
    }
  })

  it('passes the creator link code through, trimmed, for the database to resolve', async () => {
    const d = deps()
    await handleJoin(post({ ...valid, creatorRef: ' 0123456789ABCDEF0123 ' }), d)
    expect(d.submit).toHaveBeenCalledWith(expect.objectContaining({ creatorRef: '0123456789abcdef0123' }))
  })

  it('never passes on a typed creator name or the old acquisition answers, even if a browser sends them', async () => {
    const d = deps()
    await handleJoin(post({ ...valid, introducedByCreator: true, introducerReported: '@priyaruns', creatorName: 'Priya', intent: 'both', interests: ['reach_followers'], sharesContent: 'yes', audienceBand: '1k_10k' }), d)
    const sent = (d.submit as ReturnType<typeof vi.fn>).mock.calls[0][0]
    expect(Object.keys(sent).sort()).toEqual(['ageConfirmed', 'audienceSize', 'clientKey', 'contentInterests', 'country', 'creatorProfileUrl', 'creatorRef', 'email', 'emailKey',
      'feedbackWilling', 'heardVia', 'motivation', 'noticeVersion', 'participation', 'platform', 'publishingFrequency', 'source', 'waitlistConsent'])
    expect(JSON.stringify(sent)).not.toMatch(/priya|reach_followers/i)
  })

  it('refuses an incomplete or out-of-list application before reaching the database', async () => {
    for (const bad of [
      { ...valid, country: undefined },
      { ...valid, country: 'XX' },
      { ...valid, country: 'CAN' },
      { ...valid, participation: 'creator' },
      { ...valid, participation: undefined },
      { ...valid, contentInterests: [] },
      { ...valid, contentInterests: 'music' },
      { ...valid, contentInterests: ['music', 'faith'] },
      { ...valid, contentInterests: ['music', 42] },
      { ...valid, motivation: '   ' },
      { ...valid, motivation: 'x'.repeat(281) },
      { ...valid, motivation: '<b>hi</b>' },
      { ...valid, motivation: 'tab\u0000null' },
      { ...valid, motivation: 42 },
      { ...valid, feedbackWilling: undefined },
      { ...valid, feedbackWilling: 'sometimes' },
      { ...valid, heardVia: 'billboard' },
      { ...valid, platform: undefined },
      { ...valid, audienceSize: undefined },
      { ...valid, audienceSize: '1k_10k' },
      { ...valid, publishingFrequency: undefined },
      { ...valid, publishingFrequency: 'hourly' },
      { ...valid, platform: 'myspace' },
      { ...valid, participation: 'both', platform: undefined },
      { ...supporter, platform: 'youtube' },
      { ...supporter, audienceSize: 'under_1k' },
      { ...supporter, creatorProfileUrl: 'https://example.com/me' },
      { ...valid, creatorProfileUrl: 'http://example.com/me' },
      { ...valid, creatorProfileUrl: 'javascript:alert(1)' },
      { ...valid, creatorProfileUrl: 'https://maya:pw@example.com/' },
      { ...valid, creatorProfileUrl: 'https://localhost/' },
      { ...valid, creatorProfileUrl: 'https://example.com/' + 'a'.repeat(190) },
      { ...valid, creatorProfileUrl: 'not a link' },
      { ...valid, creatorRef: 'x'.repeat(41) },
    ]) {
      const d = deps()
      expect(state(await handleJoin(post(bad), d)), JSON.stringify(bad).slice(0, 200)).toBe('invalid')
      expect(d.submit).not.toHaveBeenCalled()
    }
  })

  it('keeps a 280-character motivation and a long legitimate application inside the 4 KB limit', async () => {
    const d = deps()
    const long = { ...valid, motivation: 'é'.repeat(280), contentInterests: ['food', 'money', 'tech', 'learning', 'music', 'film', 'comedy', 'gaming', 'art', 'style', 'books', 'fitness', 'sports', 'wellness', 'travel', 'family'],
      creatorProfileUrl: 'https://example.com/' + 'a'.repeat(170), turnstileToken: 't'.repeat(2048), creatorRef: '0123456789abcdef0123' }
    expect(new TextEncoder().encode(JSON.stringify(long)).length).toBeLessThanOrEqual(4096)
    expect(state(await handleJoin(post(long), d))).toBe('ok')
  })

  it('is closed when the function switch is off, before any check or call', async () => {
    const d = deps({ enabled: false })
    const out = await handleJoin(post(valid), d)
    expect([out.status, state(out)]).toEqual([503, 'closed'])
    expect(d.verifyTurnstile).not.toHaveBeenCalled()
    expect(d.submit).not.toHaveBeenCalled()
  })

  it('refuses other origins, other methods, non JSON and oversized bodies', async () => {
    const d = deps()
    expect((await handleJoin(post(valid, { origin: 'https://evil.example' }), d)).status).toBe(403)
    expect((await handleJoin(post(valid, { origin: null }), d)).status).toBe(403)
    expect((await handleJoin({ ...post(valid), method: 'OPTIONS', origin: 'https://evil.example' }, d)).status).toBe(403)
    expect((await handleJoin({ ...post(valid), method: 'PUT' }, d)).status).toBe(405)
    expect((await handleJoin(post(valid, { contentType: 'text/plain' }), d)).status).toBe(415)
    expect((await handleJoin(post({ ...valid, padding: 'x'.repeat(5000) }), d)).status).toBe(413)
    expect(d.submit).not.toHaveBeenCalled()
    const ok = await handleJoin({ ...post(valid), method: 'OPTIONS' }, d)
    expect(ok.status).toBe(204)
    expect(ok.headers['Access-Control-Allow-Headers']).toBe('content-type')
  })

  it('requires Turnstile success, an allowed hostname and the join action', async () => {
    for (const verdict of [
      { success: false, hostname: 'crevant.example', action: 'join' },
      { success: true, hostname: 'evil.example', action: 'join' },
      { success: true, action: 'join' },
      { success: true, hostname: 'crevant.example', action: 'login' },
      { success: true, hostname: 'crevant.example' },
    ]) {
      const d = deps({ verifyTurnstile: vi.fn(async () => verdict) })
      expect(state(await handleJoin(post(valid), d)), JSON.stringify(verdict)).toBe('verification_failed')
      expect(d.submit).not.toHaveBeenCalled()
    }
    const d = deps()
    expect(state(await handleJoin(post({ ...valid, turnstileToken: '' }), d))).toBe('verification_failed')
    expect(d.verifyTurnstile).not.toHaveBeenCalled()
  })

  it('answers a GET health check with ok or error only, without touching submissions', async () => {
    const d = deps({ enabled: false })
    const ok = await handleJoin({ method: 'GET', origin: null, contentType: null, body: '', ip: null }, d)
    expect([ok.status, ok.body]).toEqual([200, '{"status":"ok"}'])
    expect(ok.headers['Access-Control-Allow-Origin']).toBeUndefined()
    expect(d.submit).not.toHaveBeenCalled()
    expect(d.verifyTurnstile).not.toHaveBeenCalled()
    for (const reachable of [vi.fn(async () => false), vi.fn(async () => Promise.reject(new Error('password authentication failed for user waitlist_writer')))]) {
      const bad = await handleJoin({ method: 'GET', origin: null, contentType: null, body: '', ip: null }, deps({ databaseReachable: reachable }))
      expect([bad.status, bad.body]).toEqual([503, '{"status":"error"}'])
    }
  })

  it('treats a filled honeypot as success but stores nothing and calls nothing', async () => {
    const d = deps()
    expect(state(await handleJoin(post({ ...valid, website: 'https://spam.example' }), d))).toBe('ok')
    expect(d.verifyTurnstile).not.toHaveBeenCalled()
    expect(d.submit).not.toHaveBeenCalled()
  })

  it('rejects wrong shapes before reaching the database', async () => {
    for (const bad of [{ ...valid, email: 42 }, { ...valid, email: '' }, { ...valid, contentInterests: 'all' }, { ...valid, ageConfirmed: 'yes' }, { ...valid, noticeVersion: '' }]) {
      const d = deps()
      expect(state(await handleJoin(post(bad), d))).toBe('invalid')
      expect(d.submit).not.toHaveBeenCalled()
    }
  })

  it('never forwards fields that are no longer collected (link, campaign, marketing consent)', async () => {
    const d = deps()
    await handleJoin(post({ ...valid, publicLink: 'https://youtube.com/@maya', campaign: 'launch', marketingConsent: true }), d)
    const payload = (d.submit as ReturnType<typeof vi.fn>).mock.calls[0][0] as Record<string, unknown>
    expect(Object.keys(payload).filter((k) => /link|campaign|marketing/i.test(k))).toEqual([])
  })

  it('maps database results to statuses, and hides errors', async () => {
    const cases: Array<[Awaited<ReturnType<JoinDeps['submit']>>, number, string]> = [
      ['closed', 503, 'closed'],
      ['invalid', 400, 'invalid'],
      ['rate_limited', 429, 'rate_limited'],
      ['notice_changed', 409, 'notice_changed'],
    ]
    for (const [result, status, s] of cases) {
      const out = await handleJoin(post(valid), deps({ submit: vi.fn(async () => result) }))
      expect([out.status, state(out)]).toEqual([status, s])
    }
    const out = await handleJoin(post(valid), deps({ submit: vi.fn(async () => Promise.reject(new Error('boom maya@example.com'))) }))
    expect([out.status, out.body]).toEqual([500, '{"status":"error"}'])
  })

  it('fails safely when the salted keys cannot be made', async () => {
    const d = deps({ rateKeys: vi.fn(async () => Promise.reject(new Error('WAITLIST_RATE_SALT is missing'))) })
    expect(state(await handleJoin(post(valid), d))).toBe('error')
    expect(d.submit).not.toHaveBeenCalled()
  })

  it('never gives Cloudflare an IPv6 network as the client address', async () => {
    const d = deps()
    await handleJoin(post(valid, { ip: '2001:db8:1:2::/64' }), d)
    expect(d.verifyTurnstile).toHaveBeenCalledWith('tok', null)
  })

  it('never puts the email address in any response', async () => {
    for (const d of [deps(), deps({ enabled: false }), deps({ submit: vi.fn(async () => 'invalid' as const) })]) {
      const out = await handleJoin(post(valid), d)
      expect(JSON.stringify(out)).not.toMatch(/maya/i)
    }
  })
})

describe('salted rate limit keys', () => {
  it('are HMACs of the email and the client address with the secret salt', async () => {
    const a = await rateKeysFor('Maya@Example.com ', '203.0.113.7', SALT)
    expect(a.emailKey).toMatch(/^[0-9a-f]{64}$/)
    expect(a.clientKey).toMatch(/^[0-9a-f]{64}$/)
    expect(a.emailKey).not.toBe(a.clientKey)
    // The same address however it is typed; different with another salt.
    expect((await rateKeysFor('maya@example.com', '203.0.113.7', SALT)).emailKey).toBe(a.emailKey)
    expect((await rateKeysFor('maya@example.com', '203.0.113.7', 't'.repeat(32))).emailKey).not.toBe(a.emailKey)
    // Not a plain (unsalted) hash anyone could recompute for a known address.
    const plain = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('maya@example.com')))]
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('')
    expect(a.emailKey).not.toBe(plain)
  })

  it('share one bucket without an address, and refuse a missing or short salt', async () => {
    expect((await rateKeysFor('a@example.com', null, SALT)).clientKey).toBe((await rateKeysFor('b@example.com', null, SALT)).clientKey)
    await expect(rateKeysFor('a@example.com', '203.0.113.7', '')).rejects.toThrow()
    await expect(rateKeysFor('a@example.com', '203.0.113.7', 'short')).rejects.toThrow()
  })
})

describe('client address', () => {
  it('comes only from the trusted proxy hop, so forged entries are ignored', () => {
    expect(clientIpFrom('1.2.3.4, 9.9.9.9, 203.0.113.7', 1)).toBe('203.0.113.7')
    expect(clientIpFrom('1.2.3.4, 203.0.113.7, 10.0.0.1', 2)).toBe('203.0.113.7')
    expect(clientIpFrom('5.5.5.5, 203.0.113.7', 1)).toBe(clientIpFrom('6.6.6.6, 203.0.113.7', 1))
    // Many forged entries, and junk among them, change nothing.
    const forged = Array.from({ length: 40 }, (_, i) => `198.18.${i}.1`).join(', ')
    expect(clientIpFrom(`${forged}, <script>, , unknown, 999.1.1.1, 203.0.113.7`, 1)).toBe('203.0.113.7')
    // Two header lines arrive joined with ", "; the trusted entry is still the last.
    expect(clientIpFrom(['8.8.8.8, 1.1.1.1', '203.0.113.7'].join(', '), 1)).toBe('203.0.113.7')
  })

  it('fails safe into the shared bucket when the address cannot be trusted', () => {
    for (const bad of [null, '', 'not-an-ip', '999.1.1.1', '1.2.3.4, <script>', '1.2.3.4,', ' , ', '1.2.3.4 5.6.7.8']) {
      expect(clientIpFrom(bad, 1), String(bad)).toBeNull()
    }
    // Fewer entries than trusted hops: the only entries are the visitor's own.
    expect(clientIpFrom('203.0.113.7', 2)).toBeNull()
    // No confirmed hop count: nothing is trusted.
    for (const hops of [null, 0, 6, 1.5, -1, Number.NaN]) expect(clientIpFrom('203.0.113.7', hops), String(hops)).toBeNull()
    // An oversized header is not parsed at all.
    expect(clientIpFrom(`${'1.1.1.1, '.repeat(600)}203.0.113.7`, 1)).toBeNull()
  })

  it('treats a private or internal address in the trusted position as untrusted', () => {
    for (const internal of [
      '10.1.2.3', '172.16.0.1', '172.31.255.255', '192.168.1.1', '127.0.0.1', '169.254.1.1', '100.64.0.1', '100.127.255.255', '0.0.0.0',
      '::1', '::', 'fc00::1', 'fd12:3456:789a:1::1', 'fe80::1',
    ]) {
      expect(clientIpFrom(`203.0.113.7, ${internal}`, 1), internal).toBeNull()
    }
    for (const external of ['172.15.0.1', '172.32.0.1', '100.63.0.1', '100.128.0.1', '11.0.0.1', '192.169.0.1']) {
      expect(clientIpFrom(external, 1), external).toBe(external)
    }
    expect(clientIpFrom('2001:db8:1:2::1', 1)).toBe('2001:db8:1:2::/64')
  })

  it('groups IPv6 addresses by /64', () => {
    expect(clientIpFrom('2001:db8:1:2::1', 1)).toBe('2001:db8:1:2::/64')
    expect(clientIpFrom('2001:0db8:0001:0002:ffff:eeee:dddd:cccc', 1)).toBe('2001:db8:1:2::/64')
    expect(clientIpFrom('2001:DB8:1:2::abcd', 1)).toBe('2001:db8:1:2::/64')
    expect(clientIpFrom('2001:db8:1:3::1', 1)).not.toBe(clientIpFrom('2001:db8:1:2::1', 1))
    for (const bad of ['2001:db8::1::2', '2001:db8:1:2:3:4:5:6:7', 'g::1', ':::', '::ffff:203.0.113.7', '[2001:db8::1]']) {
      expect(clientIpFrom(bad, 1), bad).toBeNull()
    }
  })

  it('needs a confirmed hop count: 1 to 5, no default', () => {
    expect(parseTrustedHops('1')).toBe(1)
    expect(parseTrustedHops(' 2 ')).toBe(2)
    expect(parseTrustedHops('5')).toBe(5)
    for (const bad of [undefined, null, '', '0', '6', '1.0', '01', 'one', '-1', '1,2']) expect(parseTrustedHops(bad), String(bad)).toBeNull()
  })
})

describe('Turnstile verification', () => {
  it('sends the secret, token and client address, and returns hostname and action', async () => {
    const f = vi.fn(async () => new Response(JSON.stringify({ success: true, hostname: 'crevant.example', action: 'join' }), { status: 200 }))
    expect(await verifyWithCloudflare('tok', '203.0.113.7', 'sec', f as unknown as typeof fetch)).toEqual({ success: true, hostname: 'crevant.example', action: 'join', errorCodes: [] })
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('https://challenges.cloudflare.com/turnstile/v0/siteverify')
    const form = init.body as URLSearchParams
    expect([form.get('secret'), form.get('response'), form.get('remoteip')]).toEqual(['sec', 'tok', '203.0.113.7'])
    expect(await verifyWithCloudflare('tok', null, '', f as unknown as typeof fetch)).toEqual({ success: false, errorCodes: ['no-secret'] })
  })
  it('passes on only values shaped like Cloudflare codes, and says when the reply was an HTTP error', async () => {
    const token = '0.' + 'Ab9_-'.repeat(60)
    const f = vi.fn(async () => new Response(JSON.stringify({ success: false, 'error-codes': ['invalid-input-secret', 'invalid-widget-id', '<script>', 'maya@example.com', 42, token, 'a'.repeat(41)] }), { status: 200 }))
    expect((await verifyWithCloudflare(token, null, 'sec', f as unknown as typeof fetch)).errorCodes).toEqual([
      'invalid-input-secret', 'invalid-widget-id', 'unrecognized', 'unrecognized', 'unrecognized', 'unrecognized', 'unrecognized',
    ])
    const empty = vi.fn(async () => new Response(JSON.stringify({ success: false, 'error-codes': [] }), { status: 200 }))
    expect((await verifyWithCloudflare('tok', null, 'sec', empty as unknown as typeof fetch)).errorCodes).toEqual([])
    const http = vi.fn(async () => new Response('nope', { status: 403 }))
    expect(await verifyWithCloudflare('tok', null, 'sec', http as unknown as typeof fetch)).toEqual({ success: false, errorCodes: ['http-403'] })
    // An HTTP error with Cloudflare's JSON body: the status and its codes, through the same filter.
    const bad = vi.fn(async () => new Response(JSON.stringify({ success: false, 'error-codes': ['invalid-input-secret', 'maya@example.com'] }), { status: 400 }))
    expect(await verifyWithCloudflare('tok', null, 'sec', bad as unknown as typeof fetch)).toEqual({ success: false, errorCodes: ['http-400', 'invalid-input-secret', 'unrecognized'] })
    // An HTTP error is never a success, whatever the body says.
    const odd = vi.fn(async () => new Response(JSON.stringify({ success: true, hostname: 'crevant.example', action: 'join' }), { status: 400 }))
    expect((await verifyWithCloudflare('tok', null, 'sec', odd as unknown as typeof fetch)).success).toBe(false)
  })

  it('records why verification failed for the log only, never in the reply', async () => {
    const cases: [Record<string, unknown>, string][] = [
      [{ success: false, errorCodes: ['invalid-input-secret'] }, 'cloudflare_rejected:invalid-input-secret'],
      [{ success: false }, 'cloudflare_rejected:no_code'],
      [{ success: true, hostname: 'evil.example', action: 'join' }, 'hostname_not_allowed'],
      [{ success: true, hostname: 'crevant.example', action: 'login' }, 'action_mismatch'],
    ]
    for (const [verdict, note] of cases) {
      const out = await handleJoin(post(valid), deps({ verifyTurnstile: vi.fn(async () => verdict) }))
      expect([out.status, JSON.parse(out.body), out.logNote]).toEqual([400, { status: 'verification_failed' }, note])
    }
    const none = await handleJoin(post({ ...valid, turnstileToken: '' }), deps())
    expect([JSON.parse(none.body), none.logNote]).toEqual([{ status: 'verification_failed' }, 'no_token'])
    const ok = await handleJoin(post(valid), deps())
    expect(ok.logNote).toBeUndefined()
  })
})

describe('database connection', () => {
  const REF = 'kpudeppgokpjhvaqrprn'
  const OTHER = 'abcdefghijabcdefghij'
  const SUPABASE_URL = `https://${REF}.supabase.co`
  const POOL = 'aws-0-us-west-2.pooler.supabase.com'
  const URL_OK = `postgresql://waitlist_writer.${REF}:pw@${POOL}:6543/postgres`
  const DIRECT_OK = `postgresql://waitlist_writer:pw@db.${REF}.supabase.co:5432/postgres`
  const PEM = '-----BEGIN CERTIFICATE-----\nTUlJQ2FrZQ==\n-----END CERTIFICATE-----'

  it('accepts only the restricted waitlist_writer login', () => {
    expect(databaseOptions(URL_OK).url).toBe(URL_OK)
    for (const bad of [
      `postgresql://postgres.${REF}:pw@${POOL}:6543/postgres`,
      `postgresql://postgres:pw@db.${REF}.supabase.co:5432/postgres`,
      'postgresql://service_role:pw@host:5432/postgres',
      'postgresql://waitlist_admin:pw@host:5432/postgres',
      'postgresql://waitlist_writer_evil:pw@host:5432/postgres',
      'postgresql://waitlist_writer@host:5432/postgres',
      'https://waitlist_writer:pw@host/postgres',
      'not a url',
    ]) {
      expect(() => databaseOptions(bad), bad).toThrow()
    }
  })

  it('always verifies the certificate and hostname, without prepared statements', () => {
    const o = databaseOptions(URL_OK, { caCert: PEM }).options
    expect(o.ssl).toEqual({ rejectUnauthorized: true, servername: POOL, ca: PEM })
    expect(o.prepare).toBe(false)
    expect(o.max).toBe(1)
    expect(databaseOptions(URL_OK).options.ssl).toEqual({ rejectUnauthorized: true, servername: POOL })
    // A local database is verified too, unless the caller has established a local run.
    expect(databaseOptions('postgres://waitlist_writer:pw@127.0.0.1:54322/postgres').options.ssl).toEqual({ rejectUnauthorized: true, servername: '127.0.0.1' })
    expect(databaseOptions('postgres://waitlist_writer:pw@127.0.0.1:54322/postgres', { localPlaintext: true }).options.ssl).toBe(false)
    // The local exception never applies to a database elsewhere.
    expect(databaseOptions(URL_OK, { localPlaintext: true }).options.ssl).toEqual({ rejectUnauthorized: true, servername: POOL })
    expect(databaseOptions('postgres://waitlist_writer:pw@db.tls.test:5432/postgres', { localPlaintext: true }).options.ssl).toMatchObject({ rejectUnauthorized: true })
  })

  it('refuses any connection setting in the URL, so TLS cannot be weakened there', () => {
    for (const q of ['?sslmode=disable', '?sslmode=prefer', '?sslmode=require', '?ssl=false', '?ssl=0', '?options=-c%20role%3Dpostgres', '?sslrootcert=x', '?', '#x']) {
      expect(() => databaseOptions(`${URL_OK}${q}`), q).toThrow(/connection settings/)
      expect(() => checkDatabaseTarget(`${URL_OK}${q}`, SUPABASE_URL), q).toThrow(/connection settings/)
    }
  })

  it('accepts only PEM certificates as the CA, never a key or junk', () => {
    expect(databaseOptions(URL_OK, { caCert: `${PEM}\n${PEM}\n` }).options.ssl).toMatchObject({ ca: `${PEM}\n${PEM}` })
    for (const bad of ['x', 'true', '-----BEGIN PRIVATE KEY-----\nabc\n-----END PRIVATE KEY-----', `${PEM}\n-----BEGIN RSA PRIVATE KEY-----\nabc\n-----END RSA PRIVATE KEY-----`, '-----BEGIN CERTIFICATE-----\n!!\n-----END CERTIFICATE-----']) {
      expect(() => databaseOptions(URL_OK, { caCert: bad }), bad).toThrow(/PEM/)
    }
  })

  it("only accepts the database of the function's own project, from SUPABASE_URL", () => {
    expect(checkDatabaseTarget(URL_OK, SUPABASE_URL)).toEqual({ ref: REF, local: false })
    expect(checkDatabaseTarget(DIRECT_OK, SUPABASE_URL)).toEqual({ ref: REF, local: false })
    expect(checkDatabaseTarget(`postgresql://waitlist_writer.${REF}:pw@aws-1-ca-central-1.pooler.supabase.com:6543/postgres`, SUPABASE_URL).ref).toBe(REF)
    const refused: Array<[string, string]> = [
      [`postgresql://waitlist_writer.${OTHER}:pw@${POOL}:6543/postgres`, 'another project on the pooler'],
      [`postgresql://waitlist_writer:pw@db.${OTHER}.supabase.co:5432/postgres`, 'another project, direct'],
      [`postgresql://waitlist_writer.${REF}:pw@${POOL}:5432/postgres`, 'the session pooler port'],
      [`postgresql://waitlist_writer.${REF}:pw@${POOL}/postgres`, 'the pooler without its port'],
      [`postgresql://waitlist_writer:pw@db.${REF}.supabase.co:6543/postgres`, 'direct host on the pooler port'],
      [`postgresql://waitlist_writer.${REF}:pw@db.${REF}.supabase.co:5432/postgres`, 'pooler login on the direct host'],
      [`postgresql://waitlist_writer:pw@${POOL}:6543/postgres`, 'pooler without the project in the login'],
      [`postgresql://waitlist_writer.${REF}:pw@${POOL}.evil.example:6543/postgres`, 'a lookalike pooler host'],
      [`postgresql://waitlist_writer.${REF}:pw@evil-pooler.supabase.com.example.net:6543/postgres`, 'another lookalike'],
      [`postgresql://waitlist_writer:pw@db.${REF}.supabase.co.evil.example:5432/postgres`, 'a lookalike direct host'],
      ['postgresql://waitlist_writer:pw@127.0.0.1:54322/postgres', 'a local database from a hosted function'],
      [`postgresql://postgres.${REF}:pw@${POOL}:6543/postgres`, 'the broad login'],
    ]
    for (const [url, why] of refused) expect(() => checkDatabaseTarget(url, SUPABASE_URL), why).toThrow()
  })

  it('fails closed when SUPABASE_URL is missing or unrecognised', () => {
    for (const bad of ['', 'https://kpudeppgokpjhvaqrprn.supabase.co/', 'http://kpudeppgokpjhvaqrprn.supabase.co', 'https://kpudeppgokpjhvaqrprn.supabase.co.evil.example',
      'https://evil.example', 'https://KPUDEPPGOKPJHVAQRPRN.supabase.co', 'https://short.supabase.co', 'https://kpudeppgokpjhvaqrprn.supabase.com', 'http://kong:8001', 'http://10.0.0.1:8000']) {
      expect(() => checkDatabaseTarget(URL_OK, bad), bad).toThrow(/SUPABASE_URL/)
    }
  })

  it('treats a local Supabase as local only with a database on this machine', () => {
    for (const local of ['http://kong:8000', 'http://127.0.0.1:54321', 'http://localhost:54321']) {
      expect(checkDatabaseTarget('postgresql://waitlist_writer:pw@127.0.0.1:54322/postgres', local)).toEqual({ ref: null, local: true })
      expect(() => checkDatabaseTarget(URL_OK, local), local).toThrow(/local database/)
      expect(() => checkDatabaseTarget('postgresql://postgres:pw@127.0.0.1:54322/postgres', local), local).toThrow(/waitlist_writer/)
    }
  })

  it('calls only waitlist_api.submit_v3, with bound parameters', async () => {
    const calls: Array<{ text: string; values: unknown[] }> = []
    const sql = (async (strings: TemplateStringsArray, ...values: unknown[]) => {
      calls.push({ text: strings.join('$'), values })
      return [{ result: 'ok' }]
    }) as Sql
    const payload = toPayload(valid, KEYS)
    expect(await submitWithDatabase(sql, payload)).toBe('ok')
    expect(calls[0].text).toMatch(/^select waitlist_api\.submit_v3\(/)
    expect(calls[0].text).not.toMatch(/maya/i)
    expect(calls[0].values).toEqual(['maya@example.com', 'CA', 'creating', ['books', 'music'], 'I make music videos and want my fans to share in it.', 'yes',
      'youtube', '10k_50k', 'weekly', 'https://youtube.com/@maya', 'creator', 'instagram', true, true, 'notice-2026-11', KEYS.emailKey, KEYS.clientKey, null])
    const odd = (async () => [{ result: 'something else' }]) as unknown as Sql
    await expect(submitWithDatabase(odd, payload)).rejects.toThrow()
  })
})

describe('health check load limit', () => {
  it('reuses a result for 30 seconds and shares simultaneous checks', async () => {
    let t = 0
    let release: (ok: boolean) => void = () => {}
    const check = vi.fn(() => new Promise<boolean>((r) => (release = r)))
    const health = cachedHealthCheck(check, 30_000, () => t)
    const many = Promise.all(Array.from({ length: 50 }, () => health()))
    release(true)
    expect(await many).toEqual(Array(50).fill(true))
    expect(check).toHaveBeenCalledTimes(1)
    t = 29_999
    expect(await health()).toBe(true)
    expect(check).toHaveBeenCalledTimes(1)
    t = 30_000
    const again = health()
    release(true)
    await again
    expect(check).toHaveBeenCalledTimes(2)
  })

  it('caches failures for a shorter time, and treats a thrown error as a failure', async () => {
    let t = 0
    const check = vi.fn(async () => {
      throw new Error('connection refused to waitlist_writer@db')
    })
    const health = cachedHealthCheck(check, 30_000, () => t)
    expect(await health()).toBe(false)
    t = 9_999
    expect(await health()).toBe(false)
    expect(check).toHaveBeenCalledTimes(1)
    t = 10_000
    expect(await health()).toBe(false)
    expect(check).toHaveBeenCalledTimes(2)
  })
})

describe('health check reveals nothing', () => {
  it('answers with a bare status, no CORS, no configuration and no error detail, whatever is asked', async () => {
    const leaky = vi.fn(async () => Promise.reject(new Error('password authentication failed for user "waitlist_writer.kpudeppgokpjhvaqrprn" at aws-0-us-west-2.pooler.supabase.com')))
    for (const reachable of [vi.fn(async () => true), leaky]) {
      for (const req of [
        { method: 'GET', origin: null, contentType: null, body: '', ip: null },
        { method: 'GET', origin: 'https://evil.example', contentType: 'application/json', body: '{"email":"x@y.z"}', ip: '203.0.113.7' },
      ]) {
        const out = await handleJoin(req, deps({ databaseReachable: reachable }))
        expect(out.body === '{"status":"ok"}' || out.body === '{"status":"error"}').toBe(true)
        expect(Object.keys(out.headers).sort()).toEqual(['Cache-Control', 'Content-Type'])
        expect(JSON.stringify(out)).not.toMatch(/waitlist_writer|pooler|kpudeppgokpjhvaqrprn|password|203\.0|x@y/)
      }
    }
  })
})

describe('invitation preview', () => {
  it('answers with only the validity and the agreed public name, without Turnstile', async () => {
    const d = deps()
    const out = await handleJoin(post({ action: 'invite_preview', code: '7C1E94A2B05D3F68E1A9' }), d)
    expect(out.status).toBe(200)
    expect(JSON.parse(out.body)).toEqual({ status: 'ok', invite: 'valid', name: 'Priya Raman' })
    expect(d.previewInvite).toHaveBeenCalledWith('7c1e94a2b05d3f68e1a9', KEYS.clientKey)
    expect(d.verifyTurnstile).not.toHaveBeenCalled()
    expect(d.submit).not.toHaveBeenCalled()
  })

  it('never asks the database about a malformed code', async () => {
    const d = deps()
    for (const code of ['', 'nope', '7c1e94a2b05d3f68e1a', 'https://x.example', 42]) {
      const out = await handleJoin(post({ action: 'invite_preview', code }), d)
      expect(JSON.parse(out.body)).toEqual({ status: 'ok', invite: 'unavailable' })
    }
    expect(d.previewInvite).not.toHaveBeenCalled()
  })

  it('passes on nothing the database adds beyond the agreed shape', async () => {
    for (const raw of [
      { status: 'ok', invite: 'valid', name: 'Priya', creator_id: 'x' },
      { status: 'ok', invite: 'valid', name: 'x'.repeat(41) },
      { status: 'ok', invite: 'unavailable', reason: 'revoked' },
      null,
    ]) {
      const out = await handleJoin(post({ action: 'invite_preview', code: '7c1e94a2b05d3f68e1a9' }), deps({ previewInvite: vi.fn(async () => raw) }))
      expect(out.status).toBe(500)
      expect(out.body).not.toMatch(/Priya|creator_id|revoked/)
    }
  })

  it('keeps the function switch, the origin check and the database switches', async () => {
    expect((await handleJoin(post({ action: 'invite_preview', code: '7c1e94a2b05d3f68e1a9' }), deps({ enabled: false }))).status).toBe(503)
    expect((await handleJoin({ ...post({ action: 'invite_preview', code: '7c1e94a2b05d3f68e1a9' }), origin: 'https://evil.example' }, deps())).status).toBe(403)
    const closed = await handleJoin(post({ action: 'invite_preview', code: '7c1e94a2b05d3f68e1a9' }), deps({ previewInvite: vi.fn(async () => ({ status: 'closed' })) }))
    expect([closed.status, JSON.parse(closed.body)]).toEqual([503, { status: 'closed' }])
    const limited = await handleJoin(post({ action: 'invite_preview', code: '7c1e94a2b05d3f68e1a9' }), deps({ previewInvite: vi.fn(async () => ({ status: 'rate_limited' })) }))
    expect(limited.status).toBe(429)
  })
})

describe('client address mode (WAITLIST_CLIENT_ADDRESS)', () => {
  const SALT32 = 's'.repeat(32)

  it('needs an explicit, consistent choice: ignore without a hop count, or a confirmed hop count', () => {
    expect(parseClientAddressMode('ignore', '')).toEqual({ kind: 'ignore' })
    expect(parseClientAddressMode(' ignore ', undefined)).toEqual({ kind: 'ignore' })
    expect(parseClientAddressMode('', '2')).toEqual({ kind: 'forwarded', hops: 2 })
    expect(parseClientAddressMode('forwarded', '1')).toEqual({ kind: 'forwarded', hops: 1 })
    for (const [mode, hops] of [
      ['', ''], [undefined, undefined], ['ignore', '1'], ['ignore', 'x'], ['forwarded', ''], ['forwarded', '0'],
      ['IGNORE', ''], ['off', ''], ['none', ''], ['ignore,forwarded', ''], ['', '6'],
    ] as const) {
      expect(parseClientAddressMode(mode, hops), `${mode} / ${hops}`).toBeNull()
    }
  })

  it('in ignore mode never reads the forwarding header', () => {
    let reads = 0
    const header = () => { reads++; return '198.51.100.7, 203.0.113.7' }
    expect(clientIpFor({ kind: 'ignore' }, header)).toBeNull()
    expect(clientIpFor(null, header)).toBeNull()
    expect(reads).toBe(0)
    expect(clientIpFor({ kind: 'forwarded', hops: 1 }, header)).toBe('203.0.113.7')
    expect(reads).toBe(1)
  })

  it('in ignore mode gives every request its own client key, never the shared unknown bucket', async () => {
    const unknown = (await rateKeysFor('a@example.com', null, SALT32)).clientKey
    const keys = await Promise.all(Array.from({ length: 50 }, () => rateKeysForMode({ kind: 'ignore' }, 'a@example.com', null, SALT32)))
    const clientKeys = new Set(keys.map((k) => k.clientKey))
    expect(clientKeys.size).toBe(50)
    for (const k of keys) {
      expect(k.clientKey).toMatch(/^[0-9a-f]{64}$/)
      expect(k.clientKey).not.toBe(unknown)
    }
  })

  it('in ignore mode keeps the same salted per-email key, so the per-email limit still applies', async () => {
    const forwarded = await rateKeysFor('Maya@Example.com ', '203.0.113.7', SALT32)
    const ignored = await rateKeysForMode({ kind: 'ignore' }, 'maya@example.com', null, SALT32)
    expect(ignored.emailKey).toBe(forwarded.emailKey)
    await expect(rateKeysForMode({ kind: 'ignore' }, 'a@example.com', null, 'short')).rejects.toThrow()
  })

  it('in forwarded mode behaves exactly like rateKeysFor', async () => {
    const a = await rateKeysForMode({ kind: 'forwarded', hops: 1 }, 'a@example.com', '203.0.113.7', SALT32)
    expect(a).toEqual(await rateKeysFor('a@example.com', '203.0.113.7', SALT32))
  })
})
