// SP-MVP-EXT-001 stream A (foundations): the member's own private focus
// store (20270104100000): intents, focus areas with priorities, consent
// records for sensitive dimensions and the personalisation pause. Own data
// only; nothing else in the app may read it. No screen uses it yet.
//
// Absence: before the migration (member Production) the read returns null,
// the removals (remove, withdraw, clear, pause) do nothing and return null,
// and the setters throw focus_unavailable. While the focus_areas switch is
// off the server returns available: false with nothing in it and refuses the
// setters (focus_unavailable); removals still work.
import type { SupabaseClient } from '@supabase/supabase-js'
import { isMissingFunction } from '../api'
import { foundationsError, list, obj, str, type RpcError } from './foundationsCommon'

export type FocusIntent = { id: string; label: string | null; chosenAt: string | null }
export type FocusSelection = {
  id: string
  kind: 'dimension' | 'domain' | 'focus_area'
  dimension: string
  priority: boolean
  label: string | null
  /** active, deprecated (see mergedInto) or unknown (no longer in the active taxonomy). */
  status: string
  mergedInto: string | null
  updatedAt: string | null
}
export type FocusConsent = { dimension: string; consentTextId: string; grantedAt: string; endedAt: string | null; endedReason: string | null }
export type MyFocus = {
  available: boolean
  intents: FocusIntent[]
  selections: FocusSelection[]
  consents: FocusConsent[]
  personalisationPaused: boolean
  /** The optional introduction (20270108000000): any of learn_explore, connect, create_share; never a creator or consumer type. Empty before it. */
  introduction: IntroductionChoice[]
}
export const INTRODUCTION_CHOICES = ['learn_explore', 'connect', 'create_share'] as const
export type IntroductionChoice = (typeof INTRODUCTION_CHOICES)[number]
export type FocusAreaChoice = { id: string; priority?: boolean }

export function toMyFocus(data: unknown): MyFocus {
  const d = obj(data)
  const intents: FocusIntent[] = []
  for (const raw of list(d.intents)) {
    const i = obj(raw)
    const id = str(i.id)
    if (id) intents.push({ id, label: str(i.label), chosenAt: str(i.chosen_at) })
  }
  const selections: FocusSelection[] = []
  for (const raw of list(d.selections)) {
    const s = obj(raw)
    const id = str(s.id), kind = str(s.kind), dimension = str(s.dimension)
    if (!id || !dimension || !(kind === 'dimension' || kind === 'domain' || kind === 'focus_area')) continue
    selections.push({ id, kind, dimension, priority: s.priority === true, label: str(s.label), status: str(s.status) ?? 'unknown',
                      mergedInto: str(s.merged_into), updatedAt: str(s.updated_at) })
  }
  const consents: FocusConsent[] = []
  for (const raw of list(d.consents)) {
    const c = obj(raw)
    const dimension = str(c.dimension), consentTextId = str(c.consent_text_id), grantedAt = str(c.granted_at)
    if (dimension && consentTextId && grantedAt) {
      consents.push({ dimension, consentTextId, grantedAt, endedAt: str(c.ended_at), endedReason: str(c.ended_reason) })
    }
  }
  const introduction: IntroductionChoice[] = []
  for (const raw of list(d.introduction)) {
    const choice = str(obj(raw).choice)
    if (choice && (INTRODUCTION_CHOICES as readonly string[]).includes(choice)) introduction.push(choice as IntroductionChoice)
  }
  return { available: d.available === true, intents, selections, consents, personalisationPaused: d.personalisation_paused === true, introduction }
}

function fail(error: RpcError, fn: string): never {
  throw foundationsError(error, fn, 'focus_unavailable')
}

/** Everything stored about the member here (also their self-service access copy); null before 20270104100000. */
export async function fetchMyFocus(client: SupabaseClient): Promise<MyFocus | null> {
  const { data, error } = await client.rpc('app_my_focus')
  if (error) {
    if (isMissingFunction(error, 'app_my_focus')) return null
    fail(error, 'app_my_focus')
  }
  return toMyFocus(data)
}

/** Replaces the intent answers (taxonomy intent ids). */
export async function setFocusIntents(client: SupabaseClient, intents: string[]): Promise<MyFocus> {
  const { data, error } = await client.rpc('app_set_focus_intents', { p_intents: intents })
  if (error) fail(error, 'app_set_focus_intents')
  return toMyFocus(data)
}

/** Replaces the focus areas. consent_required (detail: the dimensions) until a sensitive dimension has consent. */
export async function setFocusAreas(client: SupabaseClient, choices: FocusAreaChoice[]): Promise<MyFocus> {
  const { data, error } = await client.rpc('app_set_focus_areas', {
    p_selections: choices.map((c) => ({ id: c.id, priority: c.priority === true })),
  })
  if (error) fail(error, 'app_set_focus_areas')
  return toMyFocus(data)
}

/** Records consent to a sensitive dimension under the given consent wording version. */
export async function grantFocusConsent(client: SupabaseClient, dimension: string, consentTextId: string): Promise<MyFocus> {
  const { data, error } = await client.rpc('app_grant_focus_consent', { p_dimension: dimension, p_consent_text: consentTextId })
  if (error) fail(error, 'app_grant_focus_consent')
  return toMyFocus(data)
}

// The removals: before the migration there is nothing to remove (null).
async function removal(fn: string, call: () => PromiseLike<{ data: unknown; error: RpcError }>): Promise<MyFocus | null> {
  const { data, error } = await call()
  if (error) {
    if (isMissingFunction(error, fn)) return null
    fail(error, fn)
  }
  return toMyFocus(data)
}

/** Removes one focus area at once. */
export function removeFocusArea(client: SupabaseClient, id: string): Promise<MyFocus | null> {
  return removal('app_remove_focus_area', () => client.rpc('app_remove_focus_area', { p_node: id }))
}

/** Ends the consent to a dimension and deletes its focus areas. */
export function withdrawFocusConsent(client: SupabaseClient, dimension: string): Promise<MyFocus | null> {
  return removal('app_withdraw_focus_consent', () => client.rpc('app_withdraw_focus_consent', { p_dimension: dimension }))
}

/** Deletes everything stored here. */
export function clearMyFocus(client: SupabaseClient): Promise<MyFocus | null> {
  return removal('app_clear_my_focus', () => client.rpc('app_clear_my_focus'))
}

/** Pauses or resumes personalisation from focus areas. */
export function setFocusPaused(client: SupabaseClient, paused: boolean): Promise<MyFocus | null> {
  return removal('app_set_focus_paused', () => client.rpc('app_set_focus_paused', { p_paused: paused }))
}
