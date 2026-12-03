// SP-MVP-EXT-001 round 2, stream A2 (20270108000000): the member's optional
// introduction and the creator's P18 decisions on their observed creator
// summary. Own data only (no member id is ever sent). No screen uses these
// yet; the onboarding UI comes later.
//
// Absence: before the migration (member Production) setting the
// introduction throws focus_unavailable (the same answer as while its
// switches are off); the P18 read returns null, withdrawing does nothing and
// returns null, and opting in throws observed_summary_unavailable (the same
// answer as while the observed_summary_consent switch is off).
import type { SupabaseClient } from '@supabase/supabase-js'
import { isMissingFunction } from '../api'
import { toMyFocus, type IntroductionChoice, type MyFocus } from './focus'
import { foundationsError, list, obj, str } from './foundationsCommon'

/** Replaces the optional introduction (any of the three, or none). Grants nothing, sets no type. */
export async function setMemberIntroduction(client: SupabaseClient, choices: IntroductionChoice[]): Promise<MyFocus> {
  const { data, error } = await client.rpc('app_set_member_introduction', { p_choices: choices })
  if (error) throw foundationsError(error, 'app_set_member_introduction', 'focus_unavailable')
  return toMyFocus(data)
}

export type ObservedSummaryScope = 'recommendation_signal' | 'public_display'
export type ObservedSummaryDecision = {
  scope: ObservedSummaryScope
  action: 'opt_in' | 'withdraw'
  consentTextId: string | null
  source: string
  recordedAt: string
}
export type ObservedSummaryConsent = {
  /** Whether opting in is offered (the observed_summary_consent switch). Withdrawing always works. */
  available: boolean
  recommendationSignal: boolean
  publicDisplay: boolean
  /** Every opt-in and withdrawal, oldest first (the member's access copy). */
  history: ObservedSummaryDecision[]
}

export function toObservedSummaryConsent(data: unknown): ObservedSummaryConsent {
  const d = obj(data)
  const history: ObservedSummaryDecision[] = []
  for (const raw of list(d.history)) {
    const h = obj(raw)
    const scope = str(h.scope), action = str(h.action), recordedAt = str(h.recorded_at)
    if ((scope === 'recommendation_signal' || scope === 'public_display') && (action === 'opt_in' || action === 'withdraw') && recordedAt) {
      history.push({ scope, action, consentTextId: str(h.consent_text_id), source: str(h.source) ?? 'member', recordedAt })
    }
  }
  return { available: d.available === true, recommendationSignal: d.recommendation_signal === true, publicDisplay: d.public_display === true, history }
}

/** The creator's own P18 decisions; null before 20270108000000. */
export async function fetchObservedSummaryConsent(client: SupabaseClient): Promise<ObservedSummaryConsent | null> {
  const { data, error } = await client.rpc('app_my_observed_summary_consent')
  if (error) {
    if (isMissingFunction(error, 'app_my_observed_summary_consent')) return null
    throw foundationsError(error, 'app_my_observed_summary_consent', 'observed_summary_unavailable')
  }
  return toObservedSummaryConsent(data)
}

/** Opts in, naming the consent wording version shown. observed_summary_unavailable while the switch is off or before the migration. */
export async function optInObservedSummary(client: SupabaseClient, scope: ObservedSummaryScope, consentTextId: string): Promise<ObservedSummaryConsent> {
  const { data, error } = await client.rpc('app_set_observed_summary_consent', { p_scope: scope, p_opt_in: true, p_consent_text: consentTextId })
  if (error) throw foundationsError(error, 'app_set_observed_summary_consent', 'observed_summary_unavailable')
  return toObservedSummaryConsent(data)
}

/** Withdraws (always works); null before the migration, when there is nothing to withdraw. */
export async function withdrawObservedSummary(client: SupabaseClient, scope: ObservedSummaryScope): Promise<ObservedSummaryConsent | null> {
  const { data, error } = await client.rpc('app_set_observed_summary_consent', { p_scope: scope, p_opt_in: false, p_consent_text: null })
  if (error) {
    if (isMissingFunction(error, 'app_set_observed_summary_consent')) return null
    throw foundationsError(error, 'app_set_observed_summary_consent', 'observed_summary_unavailable')
  }
  return toObservedSummaryConsent(data)
}
