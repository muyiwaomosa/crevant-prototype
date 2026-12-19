// @vitest-environment jsdom
// SP-PRODUCT-005A (rows A12, A14, A15; 20270129700000): the founder's progress funnels, the explicit shortlist and the
// controlled invitation waves in Control Center's waitlist panel, and their data layer.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { AppApi, WaitlistApplicant, WaitlistOverview, WaitlistWaves } from './api'
import { AppApiError, createSupabaseApi, messageFor } from './api'
import { AppApiProvider } from './AppApiContext'
import { WaitlistPanel } from './control'
import { draftWave, parseRecruitment, parseWaves, progressFunnels, shortlistGroups, waveOf } from './waitlistRecruitment'

afterEach(cleanup)

const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`
const W1 = '10000000-0000-4000-8000-000000000001'
const W2 = '10000000-0000-4000-8000-000000000002'
const base = (over: Partial<WaitlistApplicant>): WaitlistApplicant => ({
  waitlistId: id(0), email: 'x@example.test', joinedAt: '2026-12-01T00:00:00Z', verifiedAt: '2026-12-01T01:00:00Z', groups: [], intent: null, platform: null,
  audienceBand: null, introducedByCreator: null, source: null, fromCreatorLink: false, decision: 'pending', cohort: null, expiresAt: '2027-01-01T00:00:00Z',
  country: null, participation: null, contentInterests: [], motivation: null, feedbackWilling: null, audienceSize: null, publishingFrequency: null,
  creatorProfileUrl: null, heardVia: null, detailsAt: null, ...over,
})
const MAYA = base({ waitlistId: id(1), email: 'maya@example.test', decision: 'approved', cohort: 'creator', audienceSize: '1k_5k', country: 'CA', participation: 'creating' })
const RAJ = base({ waitlistId: id(2), email: 'raj@example.test', decision: 'approved', cohort: 'creator', audienceSize: '50k_100k', participation: 'creating' })
const SAM = base({ waitlistId: id(3), email: 'sam@example.test', decision: 'approved', cohort: 'fan', participation: 'supporting' })
const TIA = base({ waitlistId: id(4), email: 'tia@example.test', decision: 'approved', cohort: 'tester', participation: 'exploring' })
const LEE = base({ waitlistId: id(5), email: 'lee@example.test', participation: 'supporting' })

const progress = (over: Record<string, number> = {}) => ({
  members: 0, creators: 0, emerging: 0, established: 0, members_cohort: 0, testers: 0, not_invited: 0, invited: 0, delivered: 0, failed: 0, expired: 0, accepted: 0, ...over,
})
const RAW_WAVES = {
  hard_max: 50,
  may_send: true,
  waves: [
    { id: W2, number: 2, status: 'draft', size_limit: 25, created_at: '2026-12-18T10:00:00Z', confirmed_at: null, cancelled_at: null, member_ids: [id(2)],
      progress: progress({ members: 1, creators: 1, established: 1, not_invited: 1 }) },
    { id: W1, number: 1, status: 'confirmed', size_limit: 20, created_at: '2026-12-17T10:00:00Z', confirmed_at: '2026-12-17T11:00:00Z', cancelled_at: null, member_ids: [],
      progress: progress({ members: 20, creators: 2, emerging: 1, established: 1, members_cohort: 18, invited: 19, not_invited: 1, delivered: 17, failed: 1, accepted: 12 }) },
    { id: 'not-a-uuid', number: 9, status: 'draft' },
    { id: W1, number: 3, status: 'sending' },
  ],
  history: [
    { number: 2, action: 'members_added', at: '2026-12-18T10:05:00Z', changed: 1, members: 1, size_limit: 25 },
    { number: 2, action: 'created', at: '2026-12-18T10:00:00Z', changed: 0, members: 0, size_limit: 25 },
    { number: 1, action: 'confirmed', at: '2026-12-17T11:00:00Z', changed: 20, members: 20, size_limit: 20 },
    { number: 1, action: 'deleted_everything', at: '2026-12-17T11:00:00Z', changed: 0, members: 0, size_limit: 20 },
  ],
}
const RECRUITMENT = parseRecruitment({
  waitlist: { total: 100, pending_verification: 20, verified: 80 },
  waitlist_at: '2026-12-18T10:00:00Z',
  review: { total: 10, decision: { pending: 4, approved: 4, deferred: 1, declined: 1 }, shortlisted_by_cohort: { creator: 2, fan: 1, tester: 1 }, shortlisted_creators: { emerging: 1, established: 1, unknown: 0 } },
  cohorts: { invited: { creator: 2, fan: 17 }, accepted: { creator: 2, fan: 10 } },
})

describe('parsing waves (SP-PRODUCT-005A)', () => {
  it('keeps well-formed waves and history only, with their progress', () => {
    const w = parseWaves(RAW_WAVES)!
    expect(w.hardMax).toBe(50)
    expect(w.waves.map((x) => [x.number, x.status])).toEqual([[2, 'draft'], [1, 'confirmed']])
    expect(w.waves[1].progress).toMatchObject({ members: 20, invited: 19, accepted: 12, membersCohort: 18 })
    expect(w.history.map((h) => h.action)).toEqual(['members_added', 'created', 'confirmed'])
    expect(parseWaves(null)).toBeNull()
    expect(parseWaves([])).toBeNull()
    expect(draftWave(w)?.number).toBe(2)
    expect(waveOf(w).get(id(2))?.number).toBe(2)
  })

  it('groups the explicit shortlist by cohort, with who is not yet in a wave', () => {
    const groups = shortlistGroups([MAYA, RAJ, SAM, TIA, LEE], parseWaves(RAW_WAVES))
    expect(groups.map((g) => [g.cohort, g.applicants.map((a) => a.email), g.unplaced])).toEqual([
      ['creator', ['maya@example.test', 'raj@example.test'], 1],
      ['fan', ['sam@example.test'], 1],
      ['tester', ['tia@example.test'], 1],
    ])
  })

  it('builds the verification, qualification and invitation funnels from counts', () => {
    const f = progressFunnels(RECRUITMENT, parseWaves(RAW_WAVES), 12, 17)
    expect(f.verification).toEqual([
      { label: 'Applied', value: 100, of: null },
      { label: 'Verified email', value: 80, of: 80 },
      { label: 'Pending verification', value: 20, of: 20 },
    ])
    expect(f.qualification.map((s) => [s.label, s.value, s.of])).toEqual([['Under review', 10, null], ['Shortlisted', 4, 40], ['Deferred', 1, 10], ['Declined', 1, 10]])
    expect(f.invitation.map((s) => [s.label, s.value])).toEqual([['In a wave', 21], ['Invited', 19], ['Delivery confirmed', 17], ['Accepted', 12]])
    expect(progressFunnels(null, null, 0, 0).verification).toBeNull()
  })
})

describe('the waves data layer', () => {
  it('reads as absent before 20270129700000, and passes each wave action through', async () => {
    const missing = (fn: string) => ({ code: 'PGRST202', message: `Could not find the function public.${fn} without parameters in the schema cache` })
    const rpc = vi.fn(async (fn: string) => (fn === 'app_founder_waitlist_waves' ? { data: null, error: missing(fn) } : { data: null, error: missing('app_founder_waitlist_wave(p_action, p_ids, p_value, p_wave)') }))
    const api = createSupabaseApi({ rpc } as unknown as SupabaseClient, 'founder')
    expect(await api.founderWaitlistWaves()).toBeNull()
    await expect(api.founderWaitlistWave('create', null, null, 10)).rejects.toMatchObject({ code: 'not_available' })

    const rpc2 = vi.fn(async (fn: string) => (fn === 'app_founder_waitlist_waves' ? { data: RAW_WAVES, error: null } : { data: { wave_id: W2, number: 2, status: 'draft', members: 2, size_limit: 25 }, error: null }))
    const api2 = createSupabaseApi({ rpc: rpc2 } as unknown as SupabaseClient, 'founder')
    expect((await api2.founderWaitlistWaves())!.waves).toHaveLength(2)
    expect(await api2.founderWaitlistWave('add', W2, [id(1)])).toMatchObject({ members: 2 })
    expect(rpc2).toHaveBeenLastCalledWith('app_founder_waitlist_wave', { p_action: 'add', p_wave: W2, p_ids: [id(1)], p_value: null })
    await api2.founderWaitlistWave('confirm', W2, null, 2)
    expect(rpc2).toHaveBeenLastCalledWith('app_founder_waitlist_wave', { p_action: 'confirm', p_wave: W2, p_ids: null, p_value: 2 })

    // The database's refusals read as plain sentences.
    const refuse = vi.fn(async () => ({ data: null, error: { code: 'P0001', message: 'wave_full' } }))
    const api3 = createSupabaseApi({ rpc: refuse } as unknown as SupabaseClient, 'founder')
    const err = await api3.founderWaitlistWave('add', W2, [id(1)]).catch((e) => e)
    expect(err).toBeInstanceOf(AppApiError)
    expect(messageFor(err)).toMatch(/size limit/)
    expect(messageFor(new AppApiError('wave_changed'))).toMatch(/changed since you looked/)
  })
})

describe('the Control Center waitlist panel with waves', () => {
  function fake({ waves = parseWaves(RAW_WAVES), maySend = true }: { waves?: WaitlistWaves | null; maySend?: boolean } = {}) {
    let o: WaitlistOverview = {
      applicants: [MAYA, RAJ, SAM, TIA, LEE],
      invitations: { providerAccepted: 19, delivered: 17, awaitingConfirmation: 0, sending: 0, failed: 1, bounced: 0, complained: 0, replaced: 0, accepted: 12, onboarded: 10,
        expired: 0, open: 6, fromCreatorLinks: 0 },
      recent: [], maySend, lastImportAt: null, pendingDeletions: 0, pendingOutcomes: 0, recruitment: RECRUITMENT,
    }
    let w = waves
    const wave = vi.fn(async (action: string, waveId: string | null, ids?: string[] | null, value?: number | null) => {
      if (action === 'confirm' && w) w = { ...w, waves: w.waves.map((x) => (x.id === waveId ? { ...x, status: 'confirmed' as const, confirmedAt: '2026-12-18T12:00:00Z' } : x)) }
      return { wave_id: waveId ?? W2, number: 2, status: action === 'confirm' ? 'confirmed' : 'draft', members: value ?? ids?.length ?? 0, size_limit: 25 }
    })
    const send = vi.fn(async () => ({ status: 'sent', sent: 1 }))
    const decide = vi.fn(async (ids: string[], decision: WaitlistApplicant['decision']) => {
      o = { ...o, applicants: o.applicants.map((a) => (ids.includes(a.waitlistId) ? { ...a, decision } : a)) }
      return ids.length
    })
    const api = {
      founderWaitlist: vi.fn(async () => o), founderWaitlistWaves: vi.fn(async () => w), founderWaitlistWave: wave, founderWaitlistSend: send,
      founderWaitlistDecide: decide, founderWaitlistRecruitment: vi.fn(),
    } as unknown as AppApi
    render(
      <AppApiProvider api={api}>
        <WaitlistPanel />
      </AppApiProvider>,
    )
    return { wave, send, decide }
  }

  it('shows the three progress funnels and replaces the single send with Review, Shortlist and Waves', async () => {
    const { send } = fake()
    const funnels = await screen.findByTestId('waitlist-progress')
    expect(within(funnels).getByTestId('progress-verification').textContent).toContain('Verified email80 · 80%')
    expect(within(funnels).getByTestId('progress-qualification').textContent).toContain('Shortlisted4 · 40%')
    expect(within(funnels).getByTestId('progress-invitation').textContent).toContain('Accepted12')
    expect(screen.queryByRole('button', { name: /Send approved invitations/ })).toBeNull()
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['Review (1)', 'Shortlist (4)', 'Waves (2)'])
    // Review: the explicit Shortlist action.
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select lee@example.test' }))
    expect(screen.getByRole('button', { name: 'Shortlist selected (1)' })).toBeTruthy()
    expect(send).not.toHaveBeenCalled()
  })

  it('lists the shortlist by cohort with each wave, and adds the selected to the wave being assembled', async () => {
    const { wave, decide } = fake()
    fireEvent.click(await screen.findByRole('tab', { name: 'Shortlist (4)' }))
    const list = screen.getByTestId('waitlist-shortlist')
    expect(within(list).getByTestId('shortlist-creator').textContent).toContain('2 shortlisted, 1 not in a wave')
    expect(within(list).getByText('raj@example.test').closest('li')!.textContent).toContain('established creator · Wave 2 (being assembled)')
    expect(within(list).getByText('maya@example.test').closest('li')!.textContent).toContain('emerging creator · CA · Not in a wave')
    expect(within(list).queryByText('lee@example.test')).toBeNull()
    fireEvent.click(within(list).getByRole('checkbox', { name: 'Select maya@example.test' }))
    fireEvent.click(within(list).getByRole('checkbox', { name: 'Select sam@example.test' }))
    fireEvent.click(within(list).getByRole('button', { name: 'Add to wave 2 (2)' }))
    await waitFor(() => expect(wave).toHaveBeenCalledWith('add', W2, [id(1), id(3)], undefined))
    fireEvent.click(within(screen.getByTestId('waitlist-shortlist')).getByRole('checkbox', { name: 'Select tia@example.test' }))
    fireEvent.click(screen.getByRole('button', { name: 'Back to review' }))
    await waitFor(() => expect(decide).toHaveBeenCalledWith([id(4)], 'pending'))
  })

  it('invites a wave only when the founder confirms the count they see, then sends through the bridge', async () => {
    const { wave, send } = fake()
    fireEvent.click(await screen.findByRole('tab', { name: 'Waves (2)' }))
    const draft = screen.getByTestId('wave-2')
    expect(draft.textContent).toContain('1 of 25 places')
    expect(draft.textContent).toContain('1 creator (0 emerging, 1 established)')
    expect(within(draft).getByText('raj@example.test')).toBeTruthy()
    fireEvent.click(within(draft).getByRole('button', { name: 'Invite wave 2 (1)' }))
    // Nothing happens until confirmed.
    expect(wave).not.toHaveBeenCalled()
    expect(send).not.toHaveBeenCalled()
    expect(within(draft).getByRole('group', { name: 'Confirm wave 2' }).textContent).toMatch(/verified email still required/)
    fireEvent.click(within(draft).getByRole('button', { name: 'Yes, invite' }))
    await waitFor(() => expect(send).toHaveBeenCalledTimes(1))
    expect(wave).toHaveBeenCalledWith('confirm', W2, null, 1)
    expect(wave.mock.invocationCallOrder[0]).toBeLessThan(send.mock.invocationCallOrder[0])
  })

  it('shows each invited wave’s acceptance, sends the rest on request, changes the limit and keeps a history', async () => {
    const { wave, send } = fake()
    fireEvent.click(await screen.findByRole('tab', { name: 'Waves (2)' }))
    const first = screen.getByTestId('wave-1')
    const prog = within(first).getByTestId('wave-1-progress')
    expect(within(prog).getByText('Accepted').nextSibling?.textContent).toBe('12')
    expect(within(prog).getByText('Acceptance').nextSibling?.textContent).toBe('63%')
    fireEvent.click(within(first).getByRole('button', { name: 'Send the rest of wave 1 (2)' }))
    await waitFor(() => expect(send).toHaveBeenCalledTimes(1))
    expect(wave).not.toHaveBeenCalled()
    const draft = screen.getByTestId('wave-2')
    fireEvent.change(within(draft).getByLabelText('Size limit (1 to 50)'), { target: { value: '30' } })
    fireEvent.click(within(draft).getByRole('button', { name: 'Set limit' }))
    await waitFor(() => expect(wave).toHaveBeenCalledWith('limit', W2, null, 30))
    expect(screen.getByTestId('waitlist-wave-history').textContent).toContain('Wave 1 invited (20)')
  })

  it('offers a new wave only when none is being assembled, and no invite while invitations are closed', async () => {
    const closed = parseWaves({ ...RAW_WAVES, may_send: false, waves: [RAW_WAVES.waves[0]] })
    const { wave } = fake({ waves: closed, maySend: false })
    fireEvent.click(await screen.findByRole('tab', { name: 'Waves (1)' }))
    expect(screen.queryByRole('button', { name: 'Create wave' })).toBeNull()
    expect((screen.getByRole('button', { name: 'Invite wave 2 (1)' }) as HTMLButtonElement).disabled).toBe(true)
    expect(screen.getByTestId('wave-2').textContent).toContain('Invitations are closed')
    fireEvent.click(screen.getByRole('button', { name: 'Cancel wave' }))
    await waitFor(() => expect(wave).toHaveBeenCalledWith('cancel', W2, undefined, undefined))
  })

  it('creates a wave with the founder’s size', async () => {
    const { wave } = fake({ waves: parseWaves({ ...RAW_WAVES, waves: [] }) })
    fireEvent.click(await screen.findByRole('tab', { name: 'Waves (0)' }))
    fireEvent.change(screen.getByLabelText('New wave size'), { target: { value: '30' } })
    fireEvent.click(screen.getByRole('button', { name: 'Create wave' }))
    await waitFor(() => expect(wave).toHaveBeenCalledWith('create', null, null, 30))
  })

  it('keeps the single send and no tabs before 20270129700000', async () => {
    fake({ waves: null })
    await screen.findByTestId('waitlist-applicants')
    expect(screen.queryByRole('tab')).toBeNull()
    expect(screen.queryByTestId('waitlist-progress')).toBeNull()
    expect(screen.getByRole('button', { name: /Send approved invitations \(4\)/ })).toBeTruthy()
    expect(screen.getByRole('button', { name: /Approve selected/ })).toBeTruthy()
  })
})
