import { describe, expect, it, vi } from 'vitest'
import { handleHandoff, sameKey, type HandoffDeps } from './handler'

const KEY = 'k'.repeat(40)
const ID = '00000000-0000-4000-8000-000000000001'
const DETAIL = { waitlist_id: ID, country: 'CA', participation: 'creating', content_interests: ['music'], motivation: 'Making music.', feedback_willing: 'yes',
  audience_size: '10k_50k', publishing_frequency: 'weekly', creator_profile_url: 'https://example.com/me', heard_via: null }
const SUMMARY = { total: 3, pending_verification: 1, verified: 2, verified_applications: 1, verified_legacy: 1, awaiting_review: 0, handed_off: 1, invited: 0, declined: 0,
  from_creator_links: 0, participation: { creating: 1, legacy: 1 }, audience_size: { '10k_50k': 1 }, publishing_frequency: { weekly: 1 }, platform: { youtube: 1 },
  country: { CA: 2 }, content_interests: { music: 1 }, feedback_willing: { yes: 1 }, source: { unknown: 2 }, heard_via: {} }
const deps = (over: Partial<HandoffDeps> = {}): HandoffDeps => ({
  enabled: true,
  key: KEY,
  exportRows: async () => [{ waitlist_id: ID, email: 'maya@example.com', groups: [] }],
  confirm: async () => 1,
  recheck: async () => [ID],
  record: async () => true,
  withdrawals: async () => [{ waitlist_id: ID, withdrawn_at: '2026-11-28T00:00:00Z' }],
  forget: async () => 1,
  forgetEmail: async () => 1,
  details: async () => [DETAIL],
  summary: async () => SUMMARY,
  ...over,
})
const req = (body: unknown, over: Record<string, unknown> = {}) => ({
  method: 'POST', origin: null, authorization: `Bearer ${KEY}`, contentType: 'application/json', body: JSON.stringify(body), ...over,
}) as Parameters<typeof handleHandoff>[0]
const call = async (body: unknown, d = deps(), over = {}) => {
  const out = await handleHandoff(req(body, over), d)
  return { status: out.status, data: JSON.parse(out.body) }
}

describe('waitlist-handoff (BL-009)', () => {
  it('refuses browsers, missing or wrong keys, and runs closed without its login or key', async () => {
    expect((await call({ action: 'export', limit: 5 }, deps(), { origin: 'https://www.splitpost.ca' })).status).toBe(403)
    expect((await call({ action: 'export', limit: 5 }, deps(), { authorization: null })).status).toBe(401)
    expect((await call({ action: 'export', limit: 5 }, deps(), { authorization: `Bearer ${KEY}x` })).status).toBe(401)
    expect((await call({ action: 'export', limit: 5 }, deps({ enabled: false }))).status).toBe(503)
    expect((await call({ action: 'export', limit: 5 }, deps({ key: 'short' }))).status).toBe(503)
    expect((await call({ action: 'export', limit: 5 }, deps(), { method: 'GET' })).status).toBe(405)
  })
  it('exports within the limit and passes on only the expected applicant fields', async () => {
    const exportRows = vi.fn(async () => [{ waitlist_id: ID, email: 'maya@example.com', groups: ['supporter'] }])
    expect(await call({ action: 'export', limit: 200 }, deps({ exportRows }))).toEqual({ status: 200, data: { applicants: [{ waitlist_id: ID, email: 'maya@example.com', groups: ['supporter'] }] } })
    expect((await call({ action: 'export', limit: 501 })).status).toBe(400)
    expect((await call({ action: 'export', limit: 5 }, deps({ exportRows: async () => [{ waitlist_id: ID, email: 'x@y.z', interests: ['a'] }] }))).status).toBe(500)
  })
  it('rechecks, records, reads withdrawals and forgets, validating every id', async () => {
    expect(await call({ action: 'recheck', ids: [ID] })).toEqual({ status: 200, data: { eligible: [ID] } })
    expect((await call({ action: 'recheck', ids: ['not-a-uuid'] })).status).toBe(400)
    const recheck = vi.fn(async () => [ID])
    await call({ action: 'recheck', ids: [ID], replacement: true }, deps({ recheck }))
    expect(recheck).toHaveBeenCalledWith([ID], true)
    expect(await call({ action: 'confirm', ids: [ID] })).toEqual({ status: 200, data: { confirmed: 1 } })
    expect(await call({ action: 'record', id: ID, outcome: 'invited' })).toEqual({ status: 200, data: { recorded: true } })
    expect((await call({ action: 'record', id: ID, outcome: 'shortlisted' })).status).toBe(400)
    expect((await call({ action: 'withdrawals', since: null })).data.withdrawals).toHaveLength(1)
    expect((await call({ action: 'withdrawals', since: 'yesterday' })).status).toBe(400)
    expect(await call({ action: 'forget', ids: [ID] })).toEqual({ status: 200, data: { deleted: 1 } })
    expect(await call({ action: 'forget_email', email: ' Maya@Example.com ' })).toEqual({ status: 200, data: { deleted: 1 } })
    expect((await call({ action: 'forget_email', email: 'not an address' })).status).toBe(400)
    expect((await call({ action: 'drop' })).status).toBe(400)
  })
  it('never passes on an unexpected database answer', async () => {
    expect((await call({ action: 'withdrawals', since: null }, deps({ withdrawals: async () => [{ waitlist_id: ID, email: 'x@y.z' }] }))).status).toBe(500)
    expect((await call({ action: 'recheck', ids: [ID] }, deps({ recheck: async () => { throw new Error('db') } }))).status).toBe(500)
  })
  it('reads the application answers by id and the recruitment counts, passing on only their exact shapes (SP-PRODUCT-005A)', async () => {
    const details = vi.fn(async () => [DETAIL])
    expect(await call({ action: 'details', ids: [ID] }, deps({ details }))).toEqual({ status: 200, data: { details: [DETAIL] } })
    expect(details).toHaveBeenCalledWith([ID])
    expect((await call({ action: 'details', ids: [] })).status).toBe(400)
    expect((await call({ action: 'details', ids: ['not-a-uuid'] })).status).toBe(400)
    expect((await call({ action: 'details', ids: Array.from({ length: 501 }, () => ID) })).status).toBe(400)
    for (const bad of [[{ ...DETAIL, email: 'maya@example.com' }], [{ ...DETAIL, waitlist_id: 'x' }], [{ ...DETAIL, content_interests: 'music' }],
      [{ ...DETAIL, motivation: 'x'.repeat(301) }], (({ heard_via: _h, ...rest }) => [rest])(DETAIL), { details: [] }]) {
      expect((await call({ action: 'details', ids: [ID] }, deps({ details: async () => bad }))).status, JSON.stringify(bad)).toBe(500)
    }
    expect(await call({ action: 'summary' })).toEqual({ status: 200, data: { summary: SUMMARY } })
    for (const bad of [{ ...SUMMARY, emails: ['maya@example.com'] }, { ...SUMMARY, total: -1 }, { ...SUMMARY, country: { 'maya@example.com': 1 } },
      { ...SUMMARY, country: { CA: 'two' } }, (({ total: _t, ...rest }) => rest)(SUMMARY), [SUMMARY]]) {
      expect((await call({ action: 'summary' }, deps({ summary: async () => bad }))).status, JSON.stringify(bad)).toBe(500)
    }
  })
  it('compares keys without stopping at the first difference', () => {
    expect(sameKey('abc', 'abc')).toBe(true)
    expect(sameKey('abc', 'abd')).toBe(false)
    expect(sameKey('abc', 'abcd')).toBe(false)
  })
})
