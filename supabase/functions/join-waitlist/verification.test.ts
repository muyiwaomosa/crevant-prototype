import { describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { join as joinPath } from 'node:path'
import {
  makeAfterJoin,
  verificationEmailProblem,
  verificationEmailsAllowed,
  verificationMail,
  verifyOriginFor,
  type AfterJoinDeps,
} from './verification'
import { waitlistProjectRole, type Refs } from '../_shared/policy'
import { handleJoin, type JoinDeps } from './handler'

const ORIGIN = 'https://crevant.example'
const TOKEN = 'a'.repeat(64)

describe('waitlist verification email (BL-009)', () => {
  it('links to the site verification page with the token after #, never in the path or query', () => {
    const m = verificationMail('maya@example.com', 'https://www.splitpost.ca', TOKEN)
    expect(m.text).toContain(`https://www.splitpost.ca/waitlist/verify#${TOKEN}`)
    expect(m.html).toContain(`https://www.splitpost.ca/waitlist/verify#${TOKEN}`)
    expect(m.text).not.toMatch(/\?token=/)
    expect(m.text).toMatch(/expires in 48 hours/)
    expect(m.text).toMatch(/Splitpost, Ontario, Canada/)
  })
  it('only uses an https origin that is one of the allowed origins', () => {
    expect(verifyOriginFor('https://www.splitpost.ca', ['https://www.splitpost.ca'])).toBe('https://www.splitpost.ca')
    expect(verifyOriginFor('https://evil.example', ['https://www.splitpost.ca'])).toBeNull()
    expect(verifyOriginFor('http://www.splitpost.ca', ['http://www.splitpost.ca'])).toBeNull()
  })
})

const base = (over: Partial<JoinDeps> = {}): JoinDeps => ({
  enabled: true,
  allowedOrigins: [ORIGIN],
  allowedHostnames: ['crevant.example'],
  verifyTurnstile: async () => ({ success: true, hostname: 'crevant.example', action: 'join' }),
  rateKeys: async () => ({ emailKey: 'e'.repeat(64), clientKey: 'c'.repeat(64) }),
  submit: async () => 'ok',
  previewInvite: async () => ({ status: 'ok', invite: 'unavailable' }),
  databaseReachable: async () => true,
  ...over,
})
const post = (body: unknown) => ({ method: 'POST', origin: ORIGIN, contentType: 'application/json', body: JSON.stringify(body), ip: null })
// A complete SP-PRODUCT-005A application (a supporter: no creator answers).
const join = { email: 'maya@example.com', country: 'CA', participation: 'supporting', contentInterests: ['music'], motivation: 'Supporting the creators I love.',
  feedbackWilling: 'maybe', ageConfirmed: true, waitlistConsent: true, noticeVersion: 'notice-2026-11', turnstileToken: 'tok', website: '' }

describe('the join function with verification (BL-009)', () => {
  it('asks for a verification email after an accepted submission, and answers the same whatever happens to it', async () => {
    const afterJoin = vi.fn(async () => 'sent' as const)
    const a = await handleJoin(post(join), base({ afterJoin }))
    expect(afterJoin).toHaveBeenCalledWith('maya@example.com')
    const failing = await handleJoin(post(join), base({ afterJoin: async () => { throw new Error('provider_unavailable') } }))
    expect([a.status, JSON.parse(a.body).status]).toEqual([200, 'ok'])
    expect([failing.status, JSON.parse(failing.body).status, failing.logNote]).toEqual([200, 'ok', 'verification_email_failed'])
  })
  it('sends no email when the submission was not accepted', async () => {
    const afterJoin = vi.fn(async () => 'sent' as const)
    await handleJoin(post(join), base({ submit: async () => 'rate_limited', afterJoin }))
    expect(afterJoin).not.toHaveBeenCalled()
  })
  it('checks a verification link without Turnstile, and answers only verified, invalid or expired', async () => {
    const verifyEmail = vi.fn(async () => 'verified' as const)
    const turnstile = vi.fn()
    const out = await handleJoin(post({ action: 'verify_email', token: TOKEN.toUpperCase() }), base({ verifyEmail, verifyTurnstile: turnstile }))
    expect(JSON.parse(out.body)).toEqual({ status: 'verified' })
    expect(verifyEmail).toHaveBeenCalledWith(TOKEN)
    expect(turnstile).not.toHaveBeenCalled()
    const bad = await handleJoin(post({ action: 'verify_email', token: 'nope' }), base({ verifyEmail }))
    expect(JSON.parse(bad.body)).toEqual({ status: 'invalid' })
    expect(verifyEmail).toHaveBeenCalledTimes(1)
  })
  it('refuses a verification check from another origin or while closed', async () => {
    expect((await handleJoin({ ...post({ action: 'verify_email', token: TOKEN }), origin: 'https://evil.example' }, base())).status).toBe(403)
    expect((await handleJoin(post({ action: 'verify_email', token: TOKEN }), base({ enabled: false }))).status).toBe(503)
  })
})

// SP-PRODUCT-005A A17: the verification email is tested on Staging only, with a stubbed sender (nothing leaves here).
describe('verification emails on Staging only (SP-PRODUCT-005A A17)', () => {
  const STAGING_ORIGIN = 'https://splitpost-staging.example'
  const stub = (over: Partial<AfterJoinDeps> = {}) => {
    const issue = vi.fn(async () => TOKEN)
    const send = vi.fn(async () => ({ ok: true as const, id: 're_stub1' }))
    const afterJoin = makeAfterJoin({ project: 'staging', verifyOrigin: STAGING_ORIGIN, resendKey: 're_stagingkey_1234567890', issue, send, ...over })
    return { afterJoin, issue, send }
  }

  it('on Staging, with a key and an allowed origin, issues one token and sends one email to the address with the link', async () => {
    const { afterJoin, issue, send } = stub()
    expect(await afterJoin('maya@example.com')).toBe('sent')
    expect(issue).toHaveBeenCalledWith('maya@example.com')
    expect(send).toHaveBeenCalledTimes(1)
    const [mail, key] = send.mock.calls[0] as unknown as [{ to: string; text: string; subject: string }, string]
    expect(mail.to).toBe('maya@example.com')
    expect(mail.subject).toBe('Confirm your email for the Splitpost waitlist')
    expect(mail.text).toContain(`${STAGING_ORIGIN}/waitlist/verify#${TOKEN}`)
    expect(key).toBe('re_stagingkey_1234567890')
  })

  it('local Supabase may send too (development and CI)', async () => {
    const { afterJoin, send } = stub({ project: 'local' })
    expect(await afterJoin('maya@example.com')).toBe('sent')
    expect(send).toHaveBeenCalledTimes(1)
  })

  it('the waitlist project (Production) behaves exactly as before: it sends with a key and an allowed origin, and without either issues no token and sends nothing', async () => {
    const { afterJoin, issue, send } = stub({ project: 'waitlist' })
    expect(await afterJoin('maya@example.com')).toBe('sent')
    expect(issue).toHaveBeenCalledTimes(1)
    expect(send).toHaveBeenCalledTimes(1)
    for (const over of [{ resendKey: '' }, { verifyOrigin: null }] as Array<Partial<AfterJoinDeps>>) {
      const none = stub({ project: 'waitlist', ...over })
      expect(await none.afterJoin('maya@example.com')).toBe('skipped')
      expect(none.issue).not.toHaveBeenCalled()
      expect(none.send).not.toHaveBeenCalled()
    }
  })

  it('any other project, a missing key or origin, or no token sends nothing', async () => {
    for (const over of [{ project: null }, { resendKey: '' }, { verifyOrigin: null }] as Array<Partial<AfterJoinDeps>>) {
      const { afterJoin, issue, send } = stub(over)
      expect(await afterJoin('maya@example.com')).toBe('skipped')
      expect(issue).not.toHaveBeenCalled()
      expect(send).not.toHaveBeenCalled()
    }
    const { afterJoin, send } = stub({ issue: vi.fn(async () => null) })
    expect(await afterJoin('maya@example.com')).toBe('skipped')
    expect(send).not.toHaveBeenCalled()
  })

  it('a provider refusal is reported to the caller (logged as a fixed code; the visitor still gets the same answer)', async () => {
    const { afterJoin } = stub({ send: vi.fn(async () => ({ ok: false as const, error: 'provider_rejected' as const })) })
    await expect(afterJoin('maya@example.com')).rejects.toThrow('provider_rejected')
  })

  it('names why nothing is sent, for the function log, never a secret', () => {
    expect(verificationEmailsAllowed('staging')).toBe(true)
    expect(verificationEmailsAllowed('waitlist')).toBe(true)
    expect(verificationEmailsAllowed(null)).toBe(false)
    expect(verificationEmailProblem(null, true, STAGING_ORIGIN)).toMatch(/not a waitlist project/)
    expect(verificationEmailProblem('waitlist', true, STAGING_ORIGIN)).toBeNull()
    expect(verificationEmailProblem('staging', false, STAGING_ORIGIN)).toMatch(/RESEND_API_KEY is not set/)
    expect(verificationEmailProblem('staging', true, null)).toMatch(/WAITLIST_VERIFY_ORIGIN/)
    expect(verificationEmailProblem('staging', true, STAGING_ORIGIN)).toBeNull()
  })

  it('knows which project it runs in: staging, local, the waitlist project, or none (member Production above all)', () => {
    const refs: Refs = { staging: 'kpudeppgokpjhvaqrprn', waitlist: 'hmrliwoychnqrbbydorg', member: 'membersprodtestrefab' }
    expect(waitlistProjectRole('https://kpudeppgokpjhvaqrprn.supabase.co', refs)).toBe('staging')
    expect(waitlistProjectRole('http://127.0.0.1:54321', refs)).toBe('local')
    expect(waitlistProjectRole('https://hmrliwoychnqrbbydorg.supabase.co/', refs)).toBe('waitlist')
    expect(waitlistProjectRole('https://membersprodtestrefab.supabase.co', refs)).toBeNull()
    expect(waitlistProjectRole('https://abcdefghijabcdefghij.supabase.co', refs)).toBeNull()
    expect(waitlistProjectRole('', refs)).toBeNull()
  })

  it('the deployed function sends only through this gate (no other path to the verification email)', () => {
    const src = readFileSync(joinPath(__dirname, 'index.ts'), 'utf8')
    expect(src).toMatch(/const project = waitlistProjectRole\(Deno\.env\.get\('SUPABASE_URL'\)/)
    expect(src).toMatch(/const afterJoin = makeAfterJoin\(\{\s*project,/)
    expect(src).not.toMatch(/verificationMail\(/)
    expect(src.match(/sendEmail\(/g)).toHaveLength(1)
    expect(src).not.toMatch(/productionApproved/)
  })
})
