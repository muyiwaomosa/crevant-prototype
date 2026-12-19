// @vitest-environment jsdom
// SP-PRODUCT-005A: the founder's pilot recruitment view: parsing, aggregates, filters (manual selection only) and the
// Control Center panel with the new answers, the deferral and the dashboard.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { AppApi, WaitlistApplicant, WaitlistOverview } from './api'
import { createSupabaseApi } from './api'
import { AppApiProvider } from './AppApiContext'
import { WaitlistPanel } from './control'
import {
  NO_FILTER,
  applicantStatus,
  cohortProgress,
  counts,
  creatorTier,
  filterApplicants,
  parseApplicationAnswers,
  parseRecruitment,
  ranked,
  rate,
  reviewComposition,
} from './waitlistRecruitment'

afterEach(cleanup)

const RAW_RECRUITMENT = {
  waitlist: {
    total: 120, pending_verification: 20, verified: 100, verified_applications: 90, verified_legacy: 10, awaiting_review: 30, handed_off: 70, invited: 25,
    declined: 5, from_creator_links: 12,
    participation: { creating: 30, supporting: 40, both: 15, exploring: 5, legacy: 10 },
    audience_size: { under_1k: 10, '1k_5k': 8, '10k_50k': 12, '500k_plus': 2 },
    publishing_frequency: { weekly: 20 }, platform: { youtube: 18, tiktok: 12 }, country: { CA: 70, US: 25, GB: 5 },
    content_interests: { music: 50, food: 30 }, feedback_willing: { yes: 60, maybe: 30, no: 10 }, source: { ig_bio: 40, unknown: 60 }, heard_via: { creator: 15 },
    email: 'never@example.com',
  },
  waitlist_at: '2026-12-18T10:00:00Z',
  review: { total: 4, decision: { pending: 1, approved: 2, deferred: 1 }, shortlisted_by_cohort: { creator: 2 }, shortlisted_creators: { emerging: 1, established: 1, unknown: 0 } },
  cohorts: { invited: { creator: 3, fan: 40 }, accepted: { creator: 2, fan: 20 } },
}

const base = (over: Partial<WaitlistApplicant>): WaitlistApplicant => ({
  waitlistId: 'w0', email: 'x@example.test', joinedAt: '2026-12-01T00:00:00Z', verifiedAt: '2026-12-01T01:00:00Z', groups: [], intent: null, platform: null,
  audienceBand: null, introducedByCreator: null, source: null, fromCreatorLink: false, decision: 'pending', cohort: null, expiresAt: '2027-01-01T00:00:00Z',
  country: null, participation: null, contentInterests: [], motivation: null, feedbackWilling: null, audienceSize: null, publishingFrequency: null,
  creatorProfileUrl: null, heardVia: null, detailsAt: null, ...over,
})
const MAYA = base({
  waitlistId: 'w1', email: 'maya@example.test', country: 'CA', participation: 'creating', contentInterests: ['music'], motivation: 'Making <b>music</b> with fans.',
  feedbackWilling: 'yes', audienceSize: '10k_50k', publishingFrequency: 'weekly', platform: 'youtube', creatorProfileUrl: 'https://example.com/maya', detailsAt: '2026-12-18T00:00:00Z',
})
const SAM = base({ waitlistId: 'w2', email: 'sam@example.test', country: 'US', participation: 'supporting', contentInterests: ['food', 'music'], motivation: 'Support friends.', feedbackWilling: 'maybe', detailsAt: '2026-12-18T00:00:00Z' })
const LEE = base({ waitlistId: 'w3', email: 'lee@example.test', country: 'CA', participation: 'exploring', contentInterests: ['art'], motivation: 'Curious.', feedbackWilling: 'no', audienceSize: 'under_1k', decision: 'deferred', detailsAt: '2026-12-18T00:00:00Z' })
const OLD = base({ waitlistId: 'w4', email: 'old@example.test', groups: ['supporter'], intent: 'discover' })

describe('parsing the founder overview (SP-PRODUCT-005A)', () => {
  it('reads the waitlist-wide counts, review aggregates and cohorts, dropping anything that is not a count', () => {
    const r = parseRecruitment(RAW_RECRUITMENT)!
    expect(r.waitlist).toMatchObject({ total: 120, pendingVerification: 20, verified: 100, invited: 25, fromCreatorLinks: 12 })
    expect(r.waitlist!.country).toEqual({ CA: 70, US: 25, GB: 5 })
    expect(JSON.stringify(r)).not.toContain('never@example.com')
    expect(r.review.decision).toEqual({ pending: 1, approved: 2, deferred: 1 })
    expect(r.cohorts.accepted).toEqual({ creator: 2, fan: 20 })
    expect(counts({ CA: 1, 'bad key!': 2, US: -1, GB: 1.5, FR: '3' })).toEqual({ CA: 1 })
    expect(parseRecruitment(undefined)).toBeNull()
    expect(parseRecruitment({ ...RAW_RECRUITMENT, waitlist: null })!.waitlist).toBeNull()
  })

  it('reads the answers of one applicant, keeping only an https link and known choices', () => {
    expect(parseApplicationAnswers({ participation: 'creating', feedback_willing: 'yes', content_interests: ['music', 3], creator_profile_url: 'https://example.com/me' }))
      .toMatchObject({ participation: 'creating', feedbackWilling: 'yes', contentInterests: ['music'], creatorProfileUrl: 'https://example.com/me' })
    expect(parseApplicationAnswers({ participation: 'creator', feedback_willing: 'always', creator_profile_url: 'javascript:alert(1)' }))
      .toMatchObject({ participation: null, feedbackWilling: null, creatorProfileUrl: null })
    // An overview from before 20270129100000 has none of them.
    expect(parseApplicationAnswers({})).toMatchObject({ country: null, participation: null, contentInterests: [], detailsAt: null })
  })

  it('the data layer passes the deferral and the answers through, and reads them through the bridge route', async () => {
    const invoke = vi.fn(async () => ({ data: { status: 'read', details_requested: 2, details_stored: 2, summary_stored: 1 }, error: null }))
    const rpc = vi.fn(async (fn: string) => {
      if (fn === 'app_founder_waitlist_overview') {
        return { data: { applicants: [{ waitlist_id: 'w1', email: 'maya@example.test', decision: 'deferred', participation: 'both', country: 'CA', groups: [] }], invitations: {}, recent: [], recruitment: RAW_RECRUITMENT }, error: null }
      }
      return { data: 1, error: null }
    })
    const api = createSupabaseApi({ rpc, functions: { invoke } } as unknown as SupabaseClient, 'founder')
    const o = (await api.founderWaitlist())!
    expect(o.applicants[0]).toMatchObject({ decision: 'deferred', participation: 'both', country: 'CA' })
    expect(o.recruitment?.waitlist?.total).toBe(120)
    await api.founderWaitlistDecide(['w1'], 'deferred')
    expect(rpc).toHaveBeenLastCalledWith('app_founder_waitlist_decide', { p_ids: ['w1'], p_decision: 'deferred', p_cohort: null })
    expect(await api.founderWaitlistRecruitment()).toMatchObject({ status: 'read', details_stored: 2 })
    expect(invoke).toHaveBeenCalledWith('waitlist-bridge/recruitment', { body: {} })
  })
})

describe('recruitment aggregates and filters', () => {
  it('maps review decisions onto the founder statuses and creator sizes onto emerging and established', () => {
    expect([MAYA, SAM, LEE, base({ decision: 'approved' }), base({ decision: 'declined' })].map(applicantStatus)).toEqual([
      'under_review', 'under_review', 'deferred', 'shortlisted', 'declined',
    ])
    expect([creatorTier('under_1k'), creatorTier('5k_10k'), creatorTier('10k_50k'), creatorTier('500k_plus'), creatorTier(null), creatorTier('1k_10k')]).toEqual([
      'emerging', 'emerging', 'established', 'established', null, null,
    ])
  })

  it('shows progress toward 20 to 30 creators and about 50 members each, without selecting anyone', () => {
    const p = cohortProgress(parseRecruitment(RAW_RECRUITMENT)!)
    expect(p).toMatchObject({ shortlistedCreators: 2, emerging: 1, established: 1, membersWanted: 100, shortlistedMembers: 0 })
    expect([rate(1, 3), rate(0, 0)]).toEqual([33, null])
    expect(ranked({ a: 1, b: 5, c: 3 })).toEqual([['b', 5], ['c', 3], ['a', 1]])
    expect(ranked({ a: 1, b: 5, c: 3, d: 2 }, 3)).toEqual([['b', 5], ['c', 3], ['__other', 3]])
    expect(ranked({ '10k_50k': 2, under_1k: 1 }, 8, ['under_1k', '1k_5k', '10k_50k'])).toEqual([['under_1k', 1], ['10k_50k', 2]])
  })

  it('filters by status, participation, size, country, interest, feedback and text, and summarises the review list', () => {
    const all = [MAYA, SAM, LEE, OLD]
    const ids = (f: Partial<typeof NO_FILTER>) => filterApplicants(all, { ...NO_FILTER, ...f }).map((a) => a.waitlistId)
    expect(ids({})).toEqual(['w1', 'w2', 'w3', 'w4'])
    expect(ids({ status: 'deferred' })).toEqual(['w3'])
    expect(ids({ participation: 'legacy' })).toEqual(['w4'])
    expect(ids({ tier: 'established' })).toEqual(['w1'])
    expect(ids({ country: 'CA' })).toEqual(['w1', 'w3'])
    expect(ids({ interest: 'music' })).toEqual(['w1', 'w2'])
    expect(ids({ feedback: 'no' })).toEqual(['w3'])
    expect(ids({ search: 'FRIENDS' })).toEqual(['w2'])
    expect(reviewComposition(all)).toMatchObject({
      status: { under_review: 3, deferred: 1 }, participation: { creating: 1, supporting: 1, exploring: 1, legacy: 1 }, country: { CA: 2, US: 1 }, interests: { music: 2, food: 1, art: 1 },
    })
  })
})

describe('the Control Center waitlist panel with the application (SP-PRODUCT-005A)', () => {
  function fake(over: Partial<WaitlistOverview> = {}) {
    let o: WaitlistOverview = {
      applicants: [MAYA, SAM, LEE, OLD],
      invitations: { providerAccepted: 0, delivered: 10, awaitingConfirmation: 0, sending: 0, failed: 0, bounced: 0, complained: 0, replaced: 0, accepted: 5, onboarded: 0,
        expired: 0, open: 0, fromCreatorLinks: 0 },
      recent: [], maySend: false, lastImportAt: null, pendingDeletions: 0, pendingOutcomes: 0, recruitment: parseRecruitment(RAW_RECRUITMENT), ...over,
    }
    const decide = vi.fn(async (ids: string[], decision: WaitlistApplicant['decision']) => {
      o = { ...o, applicants: o.applicants.map((a) => (ids.includes(a.waitlistId) ? { ...a, decision } : a)) }
      return ids.length
    })
    const recruitment = vi.fn(async () => ({ status: 'read', details_requested: 2, details_stored: 2, summary_stored: 1 }))
    // No invitation waves here (before 20270129700000): src/app/waitlistWaves.test.tsx covers them.
    const api = { founderWaitlist: vi.fn(async () => o), founderWaitlistWaves: vi.fn(async () => null), founderWaitlistDecide: decide, founderWaitlistRecruitment: recruitment } as unknown as AppApi
    render(
      <AppApiProvider api={api}>
        <WaitlistPanel />
      </AppApiProvider>,
    )
    return { decide, recruitment }
  }

  it('shows the cohort being assembled and the whole waitlist as counts only', async () => {
    fake()
    const dash = await screen.findByTestId('recruitment-dashboard')
    const cohort = within(dash).getByTestId('recruitment-cohort')
    expect(within(cohort).getByText('Creators shortlisted (aim 20 to 30)').nextSibling?.textContent).toBe('2')
    expect(within(cohort).getByText('18 more to reach the aim')).toBeTruthy()
    expect(within(cohort).getByText('Accepted').nextSibling?.textContent).toBe('22')
    const totals = within(dash).getByTestId('recruitment-totals')
    expect(within(totals).getByText('Pending verification').nextSibling?.textContent).toBe('20')
    expect(within(totals).getByText('Invited').parentElement?.textContent).toContain('Invitation rate 25% of verified')
    const country = within(dash).getByTestId('recruitment-country')
    expect(country.textContent).toContain('Canada')
    expect(country.textContent).toContain('70 · 70%')
    // Audience bands in their own order, not by size of count.
    const bands = [...within(dash).getByTestId('recruitment-audience').querySelectorAll('li')].map((li) => li.querySelector('span span')?.textContent)
    expect(bands).toEqual(['Under 1,000', '1,000 to 4,999', '10,000 to 49,999', '500,000 or more'])
    expect(dash.textContent).toMatch(/nobody is selected, ranked or turned away automatically/)
  })

  it('says when the waitlist counts have not been read, and reads them on request', async () => {
    const { recruitment } = fake({ recruitment: parseRecruitment({ ...RAW_RECRUITMENT, waitlist: null, waitlist_at: null }) })
    expect(await screen.findByTestId('recruitment-not-read')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Read answers and counts' }))
    await waitFor(() => expect(recruitment).toHaveBeenCalledTimes(1))
    expect((await screen.findByTestId('waitlist-result')).textContent).toBe('2 application answer(s) read for 2 applicant(s) under review · waitlist counts updated')
  })

  it('shows each applicant’s answers as text, the profile link safely, and lets the founder filter and defer by hand', async () => {
    const { decide } = fake()
    const list = await screen.findByTestId('waitlist-applicants')
    expect(list.querySelectorAll(':scope > li')).toHaveLength(4)
    const maya = within(list).getByText('maya@example.test').closest('li')!
    expect(maya.textContent).toContain('Creating · Canada · 10,000 to 49,999 (established) · Weekly · feedback: Yes')
    // The motivation is plain text: markup is shown, never rendered.
    expect(within(maya).getByText('Making <b>music</b> with fans.')).toBeTruthy()
    expect(maya.querySelector('b')).toBeNull()
    const link = within(maya).getByRole('link', { name: 'https://example.com/maya' })
    expect([link.getAttribute('target'), link.getAttribute('rel')]).toEqual(['_blank', 'noopener noreferrer nofollow'])
    expect(within(list).getByText('lee@example.test').closest('li')!.textContent).toContain('Deferred (not now: offered again after this copy is removed)')
    expect(within(list).getByText('old@example.test').closest('li')!.textContent).toContain('Application answers not read yet, or an earlier form.')

    const filters = screen.getByTestId('waitlist-filters')
    fireEvent.change(within(filters).getByLabelText('Country'), { target: { value: 'CA' } })
    expect(within(screen.getByTestId('waitlist-applicants')).queryByText('sam@example.test')).toBeNull()
    expect(filters.textContent).toContain('Showing 2 of 4')
    fireEvent.change(within(filters).getByLabelText('Country'), { target: { value: 'all' } })
    fireEvent.change(within(filters).getByLabelText('Search email or motivation'), { target: { value: 'friends' } })
    expect(filters.textContent).toContain('Showing 1 of 4')

    fireEvent.click(screen.getByRole('checkbox', { name: 'Select sam@example.test' }))
    fireEvent.click(screen.getByRole('button', { name: 'Defer selected' }))
    await waitFor(() => expect(decide).toHaveBeenCalledWith(['w2'], 'deferred'))
    expect(await screen.findByText(/Deferred \(not now/)).toBeTruthy()
  })

  it('keeps the earlier panel when the database has no recruitment view yet (before 20270129100000)', async () => {
    fake({ recruitment: undefined, applicants: [OLD] })
    await screen.findByTestId('waitlist-applicants')
    expect(screen.queryByTestId('recruitment-dashboard')).toBeNull()
    expect(screen.queryByTestId('waitlist-filters')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Defer selected' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Read answers and counts' })).toBeNull()
    expect(screen.getByTestId('waitlist-applicants').textContent).toContain('Undecided')
  })
})
