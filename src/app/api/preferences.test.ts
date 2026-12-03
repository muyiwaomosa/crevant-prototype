// SP-MVP-EXT-001 round 2, stream A2 (20270108000000): the optional
// introduction and the P18 decisions, their mapping, and their absence
// handling before the migration reaches member Production.
import { describe, expect, it } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { fetchMyFocus, fetchObservedSummaryConsent, optInObservedSummary, setMemberIntroduction, withdrawObservedSummary } from '../api'

type Answer = { data?: unknown; error?: unknown }
function fakeClient(answers: Answer[]) {
  const calls: Array<{ fn: string; args?: Record<string, unknown> }> = []
  const client = {
    async rpc(fn: string, args?: Record<string, unknown>) {
      calls.push(args === undefined ? { fn } : { fn, args })
      const a = answers.shift()
      if (!a) throw new Error('unexpected extra call')
      return { data: a.data ?? null, error: a.error ?? null }
    },
  } as unknown as SupabaseClient
  return { client, calls }
}
const missing = (fn: string, params = '') => ({
  code: 'PGRST202',
  message: params ? `Could not find the function public.${fn}(${params}) in the schema cache` : `Could not find the function public.${fn} without parameters in the schema cache`,
  details: '',
})
const raised = (code: string, details = '') => ({ code: 'P0001', message: code, details })

describe('the optional introduction (20270108000000)', () => {
  const view = { available: true, intents: [], selections: [], consents: [], personalisation_paused: false,
                 introduction: [{ choice: 'learn_explore', chosen_at: 't' }, { choice: 'creator', chosen_at: 't' }, { choice: 'connect' }] }

  it('sends the choices and maps the access copy, dropping anything that is not one of the three', async () => {
    const { client, calls } = fakeClient([{ data: view }, { data: view }])
    const f = await setMemberIntroduction(client, ['learn_explore', 'connect'])
    expect(calls[0]).toEqual({ fn: 'app_set_member_introduction', args: { p_choices: ['learn_explore', 'connect'] } })
    expect(f.introduction).toEqual(['learn_explore', 'connect'])
    expect((await fetchMyFocus(client))?.introduction).toEqual(['learn_explore', 'connect'])
  })

  it('is unavailable before the migration or while switched off, and the access copy has none before it', async () => {
    const { client } = fakeClient([
      { error: missing('app_set_member_introduction', 'p_choices') }, { error: raised('focus_unavailable') }, { error: raised('invalid_focus', 'Choose any of') },
      { data: { available: true, intents: [], selections: [], consents: [], personalisation_paused: false } },
    ])
    await expect(setMemberIntroduction(client, ['connect'])).rejects.toMatchObject({ code: 'focus_unavailable' })
    await expect(setMemberIntroduction(client, ['connect'])).rejects.toMatchObject({ code: 'focus_unavailable' })
    await expect(setMemberIntroduction(client, ['connect'])).rejects.toMatchObject({ code: 'invalid_focus', detail: 'Choose any of' })
    expect((await fetchMyFocus(client))?.introduction).toEqual([])
  })
})

describe('the P18 opt-in to the observed creator summary (20270108000000)', () => {
  const state = {
    available: true, recommendation_signal: true, public_display: false,
    history: [
      { scope: 'recommendation_signal', action: 'opt_in', consent_text_id: 'observed-signal-v1', source: 'member', recorded_at: 't1' },
      { scope: 'ranking', action: 'opt_in', recorded_at: 't2' },
    ],
  }

  it('reads, opts in with the wording version and withdraws (own data only: no member id is sent)', async () => {
    const { client, calls } = fakeClient([{ data: state }, { data: state }, { data: { ...state, recommendation_signal: false } }])
    const s = await fetchObservedSummaryConsent(client)
    expect(s).toEqual({ available: true, recommendationSignal: true, publicDisplay: false,
                        history: [{ scope: 'recommendation_signal', action: 'opt_in', consentTextId: 'observed-signal-v1', source: 'member', recordedAt: 't1' }] })
    await optInObservedSummary(client, 'recommendation_signal', 'observed-signal-v1')
    expect((await withdrawObservedSummary(client, 'recommendation_signal'))?.recommendationSignal).toBe(false)
    expect(calls).toEqual([
      { fn: 'app_my_observed_summary_consent' },
      { fn: 'app_set_observed_summary_consent', args: { p_scope: 'recommendation_signal', p_opt_in: true, p_consent_text: 'observed-signal-v1' } },
      { fn: 'app_set_observed_summary_consent', args: { p_scope: 'recommendation_signal', p_opt_in: false, p_consent_text: null } },
    ])
  })

  it('before the migration: the read is null, withdrawing does nothing, opting in is unavailable; switched off: opting in is unavailable', async () => {
    const { client } = fakeClient([
      { error: missing('app_my_observed_summary_consent') },
      { error: missing('app_set_observed_summary_consent', 'p_consent_text, p_opt_in, p_scope') },
      { error: missing('app_set_observed_summary_consent', 'p_consent_text, p_opt_in, p_scope') },
      { error: raised('observed_summary_unavailable') },
      { error: raised('invalid_request', 'An opt-in names the consent wording version.') },
    ])
    expect(await fetchObservedSummaryConsent(client)).toBeNull()
    expect(await withdrawObservedSummary(client, 'public_display')).toBeNull()
    await expect(optInObservedSummary(client, 'public_display', 'observed-display-v1')).rejects.toMatchObject({ code: 'observed_summary_unavailable' })
    await expect(optInObservedSummary(client, 'public_display', 'observed-display-v1')).rejects.toMatchObject({ code: 'observed_summary_unavailable' })
    await expect(optInObservedSummary(client, 'public_display', 'x')).rejects.toMatchObject({ code: 'invalid_request' })
  })
})
