// SP-MVP-EXT-001 stream A (foundations): the taxonomy, member focus store and
// creator profile api modules, their mapping, and their absence handling
// before 20270104000000 to 20270104200000 reach member Production.
import { describe, expect, it } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import {
  AppApiError, clearCreatorProfile, clearMyFocus, fetchCreatorProfile, fetchMyCreatorProfile, fetchMyFocus, fetchTaxonomy, grantFocusConsent,
  messageFor, removeFocusArea, saveCreatorProfile, setFocusAreas, setFocusIntents, setFocusPaused, toProfilePayload, withdrawFocusConsent,
} from '../api'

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

describe('the taxonomy read (20270104000000)', () => {
  it('maps the active version, dropping malformed rows and unknown tiers', async () => {
    const { client, calls } = fakeClient([{ data: {
      available: true, release: 'tx-0.1',
      nodes: [
        { id: 'dim.health', kind: 'dimension', parent: null, label: 'Health', member_label: null, description: 'Body', synonyms: ['wellbeing', 3], sensitivity: 'high', legacy_slug: null, sort_order: 1 },
        { id: 'int.food', kind: 'interest', parent: null, label: 'Food', sensitivity: 'loud', legacy_slug: 'food' },
        { id: 'bad', kind: 'topic' },
      ],
      mappings: [{ from: 'dim.health', relation: 'explores', to: 'int.food' }, { from: 'x' }],
    } }])
    const t = await fetchTaxonomy(client)
    expect(calls).toEqual([{ fn: 'app_taxonomy' }])
    expect(t?.release).toBe('tx-0.1')
    expect(t?.nodes.map((n) => [n.id, n.sensitivity, n.synonyms, n.legacySlug, n.sortOrder])).toEqual([
      ['dim.health', 'high', ['wellbeing'], null, 1], ['int.food', 'standard', [], 'food', null],
    ])
    expect(t?.mappings).toEqual([{ from: 'dim.health', relation: 'explores', to: 'int.food' }])
  })

  it('is absent (null) before the migration, and empty while switched off', async () => {
    const { client } = fakeClient([{ error: missing('app_taxonomy') }, { data: { available: false, release: null, nodes: [], mappings: [] } }, { error: missing('app_other') }])
    expect(await fetchTaxonomy(client)).toBeNull()
    expect(await fetchTaxonomy(client)).toEqual({ available: false, release: null, nodes: [], mappings: [] })
    await expect(fetchTaxonomy(client)).rejects.toBeInstanceOf(AppApiError)
  })
})

describe('the private member focus store (20270104100000)', () => {
  const view = {
    available: true,
    intents: [{ id: 'itn.learn_grow', label: 'Learn and grow', chosen_at: '2026-12-03T10:00:00Z' }],
    selections: [
      { id: 'dim.career', kind: 'dimension', dimension: 'dim.career', priority: true, label: 'Career', status: 'active', merged_into: null, updated_at: 't' },
      { id: 'x', kind: 'problem', dimension: 'dim.career' },
    ],
    consents: [{ dimension: 'dim.health', consent_text_id: 'focus-consent-health-v1', granted_at: 't1', ended_at: 't2', ended_reason: 'withdrawn' }],
    personalisation_paused: false,
  }

  it('reads, maps and sends the member functions their arguments (own data only: no member id is ever sent)', async () => {
    const { client, calls } = fakeClient([{ data: view }, { data: view }, { data: view }, { data: view }, { data: view }, { data: view }, { data: view }, { data: view }])
    const f = await fetchMyFocus(client)
    expect(f?.selections.map((s) => [s.id, s.priority])).toEqual([['dim.career', true]])
    expect(f?.intents[0]).toEqual({ id: 'itn.learn_grow', label: 'Learn and grow', chosenAt: '2026-12-03T10:00:00Z' })
    expect(f?.consents[0].endedReason).toBe('withdrawn')
    await setFocusIntents(client, ['itn.learn_grow'])
    await setFocusAreas(client, [{ id: 'dim.career', priority: true }, { id: 'dom.career.growth' }])
    await grantFocusConsent(client, 'dim.health', 'focus-consent-health-v1')
    await removeFocusArea(client, 'dim.career')
    await withdrawFocusConsent(client, 'dim.health')
    await setFocusPaused(client, true)
    await clearMyFocus(client)
    expect(calls).toEqual([
      { fn: 'app_my_focus' },
      { fn: 'app_set_focus_intents', args: { p_intents: ['itn.learn_grow'] } },
      { fn: 'app_set_focus_areas', args: { p_selections: [{ id: 'dim.career', priority: true }, { id: 'dom.career.growth', priority: false }] } },
      { fn: 'app_grant_focus_consent', args: { p_dimension: 'dim.health', p_consent_text: 'focus-consent-health-v1' } },
      { fn: 'app_remove_focus_area', args: { p_node: 'dim.career' } },
      { fn: 'app_withdraw_focus_consent', args: { p_dimension: 'dim.health' } },
      { fn: 'app_set_focus_paused', args: { p_paused: true } },
      { fn: 'app_clear_my_focus' },
    ])
  })

  it('before the migration: the read is null, removals do nothing, setters are unavailable', async () => {
    const { client } = fakeClient([
      { error: missing('app_my_focus') }, { error: missing('app_clear_my_focus') }, { error: missing('app_set_focus_paused', 'p_paused') },
      { error: missing('app_remove_focus_area', 'p_node') }, { error: missing('app_withdraw_focus_consent', 'p_dimension') },
      { error: missing('app_set_focus_areas', 'p_selections') }, { error: missing('app_set_focus_intents', 'p_intents') },
    ])
    expect(await fetchMyFocus(client)).toBeNull()
    expect(await clearMyFocus(client)).toBeNull()
    expect(await setFocusPaused(client, true)).toBeNull()
    expect(await removeFocusArea(client, 'dim.career')).toBeNull()
    expect(await withdrawFocusConsent(client, 'dim.health')).toBeNull()
    await expect(setFocusAreas(client, [])).rejects.toMatchObject({ code: 'focus_unavailable' })
    await expect(setFocusIntents(client, [])).rejects.toMatchObject({ code: 'focus_unavailable' })
  })

  it('keeps the server codes, with the dimensions needing consent', async () => {
    const { client } = fakeClient([{ error: raised('consent_required', 'dim.health,dim.finances') }, { error: raised('focus_unavailable') }, { error: raised('something_else') }])
    await expect(setFocusAreas(client, [{ id: 'goal.health.sleep' }])).rejects.toMatchObject({ code: 'consent_required', detail: 'dim.health,dim.finances' })
    await expect(setFocusIntents(client, ['itn.learn_grow'])).rejects.toMatchObject({ code: 'focus_unavailable' })
    const e = await setFocusIntents(client, []).catch((x: unknown) => x)
    expect(e).toBeInstanceOf(AppApiError)
    expect((e as AppApiError).code).toBe('unknown')
    expect(messageFor(e)).toBe(messageFor(new AppApiError('unknown')))
  })
})

describe('the creator profile store (20270104200000)', () => {
  const own = {
    available: true,
    purposes: [{ id: 'shr.teach', label: 'Teach' }],
    subjects: [{ id: 'top.cooking', kind: 'topic', label: 'Cooking' }, { id: 'dim.health', kind: 'dimension' }],
    outcomes: [{ id: 'out.confident', label: 'Help people feel confident' }],
    background: [{ type: 'bkg.faith_values', type_label: 'Faith', subject: null, subject_label: null, self_declared: false, verified: true, public: false,
                   consent_text_id: 'creator-faith-v1', consented_at: 't', added_at: 't' }],
    description: 'I cook.',
    visibility: { purposes: true, subjects: false, outcomes: false, description: true },
  }

  it('maps the own read: background is always self-declared, never verified', async () => {
    const { client, calls } = fakeClient([{ data: own }])
    const p = await fetchMyCreatorProfile(client)
    expect(calls).toEqual([{ fn: 'app_my_creator_profile' }])
    expect(p?.subjects).toEqual([{ id: 'top.cooking', kind: 'topic', label: 'Cooking' }])
    expect(p?.background).toEqual([{ type: 'bkg.faith_values', typeLabel: 'Faith', subject: null, subjectLabel: null, selfDeclared: true, public: false,
                                     consentTextId: 'creator-faith-v1', consentedAt: 't' }])
    expect(p?.background[0]).not.toHaveProperty('verified')
    expect(p?.visibility).toEqual({ purposes: true, subjects: false, outcomes: false, description: true })
  })

  it('reads another creator by id; the public read has no visibility or consent', async () => {
    const { client, calls } = fakeClient([{ data: { available: true, purposes: [], subjects: [], outcomes: [], description: null,
                                                     background: [{ type: 'bkg.professional', type_label: 'Professional', subject: null, subject_label: null, self_declared: true }] } }])
    const p = await fetchCreatorProfile(client, '00000000-0000-4000-8000-000000000001')
    expect(calls).toEqual([{ fn: 'app_creator_profile', args: { p_member: '00000000-0000-4000-8000-000000000001' } }])
    expect(p?.visibility).toBeNull()
    expect(p?.background[0]).toEqual({ type: 'bkg.professional', typeLabel: 'Professional', subject: null, subjectLabel: null, selfDeclared: true })
  })

  it('sends only the sections given, trimmed, private unless shown', async () => {
    expect(toProfilePayload({ description: '  Hi  ' })).toEqual({ description: 'Hi' })
    expect(toProfilePayload({ description: '   ' })).toEqual({ description: null })
    expect(toProfilePayload({ visibility: { subjects: true } })).toEqual({ visibility: { subjects: true } })
    const { client, calls } = fakeClient([{ data: own }])
    await saveCreatorProfile(client, { purposes: ['shr.teach'], background: [{ type: 'bkg.professional', subject: 'top.cooking' }, { type: 'bkg.faith_values', consentTextId: 'creator-faith-v1', public: true }] })
    expect(calls).toEqual([{ fn: 'app_set_creator_profile', args: { p_profile: {
      purposes: ['shr.teach'],
      background: [{ type: 'bkg.professional', subject: 'top.cooking', public: false }, { type: 'bkg.faith_values', public: true, consent_text_id: 'creator-faith-v1' }],
    } } }])
  })

  it('before the migration: reads are null, clearing does nothing, saving is unavailable; server codes are kept', async () => {
    const { client } = fakeClient([
      { error: missing('app_my_creator_profile') }, { error: missing('app_creator_profile', 'p_member') }, { error: missing('app_clear_creator_profile') },
      { error: missing('app_set_creator_profile', 'p_profile') }, { error: raised('description_claims_verification') }, { error: raised('consent_required', 'bkg.faith_values') },
    ])
    expect(await fetchMyCreatorProfile(client)).toBeNull()
    expect(await fetchCreatorProfile(client, 'x')).toBeNull()
    expect(await clearCreatorProfile(client)).toBeNull()
    await expect(saveCreatorProfile(client, { description: 'x' })).rejects.toMatchObject({ code: 'creator_profile_unavailable' })
    await expect(saveCreatorProfile(client, { description: 'Verified' })).rejects.toMatchObject({ code: 'description_claims_verification' })
    await expect(saveCreatorProfile(client, { background: [{ type: 'bkg.faith_values' }] })).rejects.toMatchObject({ code: 'consent_required', detail: 'bkg.faith_values' })
  })
})
