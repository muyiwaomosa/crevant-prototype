// SP-MVP-EXT-001: the member's own preferences in one place for the screens
// (08-UX-PREVIEWS revision 3: onboarding, Make Splitpost yours, What you
// share). Each call is the api module's own, with its absence handling: on a
// database without the functions (member Production) the reads are null and
// nothing is shown, because the screens only appear while the switches are on.
import type { SupabaseClient } from '@supabase/supabase-js'
import { isMissingFunction, toAppError } from '../api'
import { fetchTaxonomy, type Taxonomy } from './taxonomy'
import {
  clearMyFocus,
  fetchMyFocus,
  grantFocusConsent,
  setFocusAreas,
  setFocusPaused,
  withdrawFocusConsent,
  type FocusAreaChoice,
  type IntroductionChoice,
  type MyFocus,
} from './focus'
import {
  fetchObservedSummaryConsent,
  optInObservedSummary,
  setMemberIntroduction,
  withdrawObservedSummary,
  type ObservedSummaryConsent,
  type ObservedSummaryScope,
} from './preferences'
import {
  clearCreatorProfile,
  fetchCreatorProfile,
  fetchMyCreatorProfile,
  saveCreatorProfile,
  type CreatorProfile,
  type CreatorProfileChanges,
} from './creatorProfile'
import { list, obj, str } from './foundationsCommon'

/** The creator's own observed summary (app_observed_creator_profile): what their public posts are mostly about. */
export type ObservedSummary = { available: boolean; topics: Array<{ id: string; label: string }>; purposes: Array<{ id: string; label: string }> }

export function toObservedSummary(data: unknown): ObservedSummary {
  const d = obj(data)
  const items = (v: unknown) =>
    list(v).flatMap((raw) => {
      const o = obj(raw)
      const id = str(o.id), label = str(o.label)
      return id && label ? [{ id, label }] : []
    })
  return { available: d.available === true, topics: items(d.topics), purposes: items(d.purposes) }
}

/** The signed-in creator's own summary; null before the function exists. Never anyone else's. */
export async function fetchMyObservedSummary(client: SupabaseClient): Promise<ObservedSummary | null> {
  const { data, error } = await client.rpc('app_observed_creator_profile')
  if (error) {
    if (isMissingFunction(error, 'app_observed_creator_profile')) return null
    throw toAppError(error)
  }
  return toObservedSummary(data)
}

export type MemberPreferencesApi = {
  taxonomy(): Promise<Taxonomy | null>
  myFocus(): Promise<MyFocus | null>
  setFocusAreas(choices: FocusAreaChoice[]): Promise<MyFocus>
  grantFocusConsent(dimension: string, consentTextId: string): Promise<MyFocus>
  withdrawFocusConsent(dimension: string): Promise<MyFocus | null>
  clearMyFocus(): Promise<MyFocus | null>
  setFocusPaused(paused: boolean): Promise<MyFocus | null>
  /** The optional introduction (app_set_member_introduction). The superseded app_set_focus_intents is never called. */
  setIntroduction(choices: IntroductionChoice[]): Promise<MyFocus>
  myCreatorProfile(): Promise<CreatorProfile | null>
  creatorProfile(memberId: string): Promise<CreatorProfile | null>
  saveCreatorProfile(changes: CreatorProfileChanges): Promise<CreatorProfile>
  clearCreatorProfile(): Promise<CreatorProfile | null>
  observedConsent(): Promise<ObservedSummaryConsent | null>
  optInObserved(scope: ObservedSummaryScope, consentTextId: string): Promise<ObservedSummaryConsent>
  withdrawObserved(scope: ObservedSummaryScope): Promise<ObservedSummaryConsent | null>
  observedSummary(): Promise<ObservedSummary | null>
}

export function createMemberPreferencesApi(client: SupabaseClient): MemberPreferencesApi {
  return {
    taxonomy: () => fetchTaxonomy(client),
    myFocus: () => fetchMyFocus(client),
    setFocusAreas: (choices) => setFocusAreas(client, choices),
    grantFocusConsent: (dimension, textId) => grantFocusConsent(client, dimension, textId),
    withdrawFocusConsent: (dimension) => withdrawFocusConsent(client, dimension),
    clearMyFocus: () => clearMyFocus(client),
    setFocusPaused: (paused) => setFocusPaused(client, paused),
    setIntroduction: (choices) => setMemberIntroduction(client, choices),
    myCreatorProfile: () => fetchMyCreatorProfile(client),
    creatorProfile: (memberId) => fetchCreatorProfile(client, memberId),
    saveCreatorProfile: (changes) => saveCreatorProfile(client, changes),
    clearCreatorProfile: () => clearCreatorProfile(client),
    observedConsent: () => fetchObservedSummaryConsent(client),
    optInObserved: (scope, textId) => optInObservedSummary(client, scope, textId),
    withdrawObserved: (scope) => withdrawObservedSummary(client, scope),
    observedSummary: () => fetchMyObservedSummary(client),
  }
}
