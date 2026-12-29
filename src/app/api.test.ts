import { describe, expect, it } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { AppApiError, DELETION_REGISTER_RPCS, createSupabaseApi, isMissingFunction, isMissingRequestIdVersion, toMyProgress } from './api'

// The exact answers local Supabase gave when the request id versions were not
// deployed (PostgREST lists the parameters it searched for, alphabetically).
const MISSING_POST = {
  code: 'PGRST202',
  message: 'Could not find the function public.app_create_post(p_body, p_request_id) in the schema cache',
  details: 'Searched for the function public.app_create_post with parameters p_body, p_request_id or with a single unnamed json/jsonb parameter, but no matches were found in the schema cache.',
  hint: 'Perhaps you meant to call the function public.app_create_post(p_body)',
}
const MISSING_COMMENT = {
  code: 'PGRST202',
  message: 'Could not find the function public.app_add_comment(p_body, p_post, p_request_id) in the schema cache',
  details: '',
  hint: 'Perhaps you meant to call the function public.app_add_comment(p_body, p_post)',
}
// What supabase-js returns when the request never got an answer.
const NETWORK = { code: '', message: 'TypeError: Failed to fetch', details: 'TypeError: Failed to fetch', hint: '' }

type Answer = { data?: unknown; error?: unknown } | Error
function fakeClient(answers: Answer[]) {
  const calls: Array<{ fn: string; args: Record<string, unknown> }> = []
  const client = {
    async rpc(fn: string, args: Record<string, unknown>) {
      calls.push({ fn, args })
      const a = answers.shift()
      if (!a) throw new Error('unexpected extra call')
      if (a instanceof Error) throw a
      return { data: a.data ?? null, error: a.error ?? null }
    },
    // The legacy own-row profile update (only before 20261122000000).
    from(table: string) {
      return {
        update(values: Record<string, unknown>) {
          return {
            async eq(col: string, val: unknown) {
              calls.push({ fn: `update ${table}`, args: { ...values, [col]: val } })
              const a = answers.shift()
              if (!a || a instanceof Error) throw new Error('unexpected extra call')
              return { data: a.data ?? null, error: a.error ?? null }
            },
          }
        },
      }
    },
  }
  return { api: createSupabaseApi(client as unknown as SupabaseClient, 'u1'), calls }
}

describe('isMissingRequestIdVersion', () => {
  it('is true only for PGRST202 naming exactly this function with p_request_id', () => {
    expect(isMissingRequestIdVersion(MISSING_POST, 'app_create_post')).toBe(true)
    expect(isMissingRequestIdVersion(MISSING_COMMENT, 'app_add_comment')).toBe(true)
    // Another function, or the original signature itself missing, or another code.
    expect(isMissingRequestIdVersion(MISSING_POST, 'app_add_comment')).toBe(false)
    expect(isMissingRequestIdVersion({ ...MISSING_POST, message: 'Could not find the function public.app_create_post(p_body) in the schema cache' }, 'app_create_post')).toBe(false)
    expect(isMissingRequestIdVersion({ ...MISSING_POST, message: 'Could not find the function public.app_create_post_x(p_body, p_request_id) in the schema cache' }, 'app_create_post')).toBe(false)
    expect(isMissingRequestIdVersion({ ...MISSING_POST, code: 'PGRST203' }, 'app_create_post')).toBe(false)
    expect(isMissingRequestIdVersion({ ...MISSING_POST, code: '' }, 'app_create_post')).toBe(false)
    expect(isMissingRequestIdVersion({ code: 'PGRST202', message: '' }, 'app_create_post')).toBe(false)
    expect(isMissingRequestIdVersion(NETWORK, 'app_create_post')).toBe(false)
    expect(isMissingRequestIdVersion(null, 'app_create_post')).toBe(false)
  })
})

describe('posting with a request id', () => {
  it('sends the request id first, and uses only that call when it works', async () => {
    const { api, calls } = fakeClient([{ data: 'post-1' }])
    expect(await api.createPost('Hello', 'rq-1')).toBe('post-1')
    expect(calls).toEqual([{ fn: 'app_create_post', args: { p_body: 'Hello', p_request_id: 'rq-1' } }])
  })

  it('falls back once to the original call when the database has no request id version (old schema)', async () => {
    const { api, calls } = fakeClient([{ error: MISSING_POST }, { data: 'post-2' }])
    expect(await api.createPost('Hello', 'rq-2')).toBe('post-2')
    expect(calls).toEqual([
      { fn: 'app_create_post', args: { p_body: 'Hello', p_request_id: 'rq-2' } },
      { fn: 'app_create_post', args: { p_body: 'Hello' } },
    ])
  })

  it('never sends a second write after an ambiguous failure', async () => {
    const ambiguous: Answer[] = [
      { error: NETWORK }, // no answer: the first write may have been stored
      { error: { code: '57014', message: 'canceling statement due to statement timeout' } },
      { error: { code: '', message: 'upstream request timeout' } },
      { error: { code: 'PGRST000', message: 'Could not connect to the database' } },
      { error: { code: '23505', message: 'duplicate key value violates unique constraint' } },
      { error: { ...MISSING_POST, message: 'Could not find the function public.app_add_comment(p_body, p_post, p_request_id) in the schema cache' } },
      new TypeError('Failed to fetch'), // the client itself throwing
    ]
    for (const answer of ambiguous) {
      const { api, calls } = fakeClient([answer])
      await expect(api.createPost('Hello', 'rq-3')).rejects.toBeInstanceOf(Error)
      expect(calls, JSON.stringify(answer)).toHaveLength(1)
    }
    const { api } = fakeClient([{ error: NETWORK }])
    await expect(api.createPost('Hello', 'rq-4')).rejects.toEqual(new AppApiError('network'))
  })

  it('reports a failure of the fallback call itself, without trying again', async () => {
    const { api, calls } = fakeClient([{ error: MISSING_POST }, { error: { code: 'P0001', message: 'rate_limited' } }])
    await expect(api.createPost('Hello', 'rq-5')).rejects.toEqual(new AppApiError('rate_limited'))
    expect(calls).toHaveLength(2)
  })

  it('without a request id, sends only the original call', async () => {
    const { api, calls } = fakeClient([{ data: 'post-6' }])
    expect(await api.createPost('Hello')).toBe('post-6')
    expect(calls).toEqual([{ fn: 'app_create_post', args: { p_body: 'Hello' } }])
  })
})

describe('commenting with a request id', () => {
  it('falls back once to the original call on the old schema', async () => {
    const { api, calls } = fakeClient([{ error: MISSING_COMMENT }, { data: 'c-1' }])
    expect(await api.addComment('p1', 'Nice', 'rq-c1')).toBe('c-1')
    expect(calls).toEqual([
      { fn: 'app_add_comment', args: { p_post: 'p1', p_body: 'Nice', p_request_id: 'rq-c1' } },
      { fn: 'app_add_comment', args: { p_post: 'p1', p_body: 'Nice' } },
    ])
  })

  it('never sends a second write after an ambiguous failure, or a PGRST202 about posting', async () => {
    for (const answer of [{ error: NETWORK }, { error: MISSING_POST }, new TypeError('Failed to fetch')] as Answer[]) {
      const { api, calls } = fakeClient([answer])
      await expect(api.addComment('p1', 'Nice', 'rq-c2')).rejects.toBeInstanceOf(Error)
      expect(calls).toHaveLength(1)
    }
  })
})

describe('pilot membership (20261122000000)', () => {
  it('reads the account\'s own access state, and treats anything unexpected as no access', async () => {
    const { api, calls } = fakeClient([
      { data: [{ status: 'active', expires_at: '2026-12-31T00:00:00Z' }] },
      { data: [{ status: 'revoked', expires_at: null }] },
      { data: [{ status: 'expired', expires_at: '2026-11-01T00:00:00Z' }] },
      { data: [{ status: 'attestation_required', expires_at: null }] },
      { data: [{ status: 'something-new' }] },
      { data: 'link_required' },
      { data: [] },
      { data: 'link_required' },
    ])
    expect(await api.accessState()).toEqual({ status: 'active', expiresAt: '2026-12-31T00:00:00Z' })
    expect(await api.accessState()).toEqual({ status: 'revoked', expiresAt: null })
    expect(await api.accessState()).toEqual({ status: 'expired', expiresAt: null })
    expect(await api.accessState()).toEqual({ status: 'attestation_required', expiresAt: null })
    expect(await api.accessState()).toEqual({ status: 'none', expiresAt: null, registration: 'link_required' })
    expect(await api.accessState()).toEqual({ status: 'none', expiresAt: null, registration: 'link_required' })
    // Only a 'none' state tries to claim membership through a registration link.
    expect(calls.map((c) => c.fn)).toEqual(['app_access_state', 'app_access_state', 'app_access_state', 'app_access_state', 'app_access_state', 'app_claim_access', 'app_access_state', 'app_claim_access'])
  })

  it('claims membership through the registration link (20261130000000) and explains every outcome', async () => {
    const none = { data: [{ status: 'none', expires_at: null }] }
    const outcomes = ['not_confirmed', 'invalid', 'paused', 'closed', 'full', 'referrer_limit', 'link_required'] as const
    for (const o of outcomes) {
      const { api } = fakeClient([none, { data: o }])
      expect(await api.accessState(), o).toEqual({ status: 'none', expiresAt: null, registration: o })
    }
    const granted = fakeClient([none, { data: 'active' }])
    expect(await granted.api.accessState()).toEqual({ status: 'active', expiresAt: null })
    expect(granted.calls[1]).toEqual({ fn: 'app_claim_access', args: { p_code: null, p_adult_attested: false, p_wording_version: 'adult-v2' } })
    const revoked = fakeClient([none, { data: 'revoked' }])
    expect(await revoked.api.accessState()).toEqual({ status: 'revoked', expiresAt: null })
    // An unexpected answer is never access.
    for (const data of ['ACTIVE', 'admin', null, 7]) {
      const { api } = fakeClient([none, { data }])
      expect((await api.accessState()).status, String(data)).toBe('none')
    }
    // A failed claim asks to retry; before the migration there is nothing to claim.
    const failed = fakeClient([none, { error: { code: 'XX000', message: 'boom' } }])
    expect(await failed.api.accessState()).toEqual({ status: 'none', expiresAt: null, registration: 'retry' })
    const missing = fakeClient([none, { error: { code: 'PGRST202', message: 'Could not find the function public.app_claim_access(p_adult_attested, p_code, p_wording_version) in the schema cache' } }])
    expect(await missing.api.accessState()).toEqual({ status: 'none', expiresAt: null })
  })

  it('a claim refused because documents became required after sign-up asks to finish joining (20270119000000)', async () => {
    const none = { data: [{ status: 'none', expires_at: null }] }
    const { api } = fakeClient([none, { error: { code: 'P0001', message: 'policies_not_accepted' } }])
    expect(await api.accessState()).toEqual({ status: 'none', expiresAt: null, registration: 'policies_required' })
  })

  it('finishing joining (SP-ACT-001 R1.6): the status, and before the migration nothing to offer', async () => {
    const ok = fakeClient([{ data: { required: { terms: '1.0' }, adult_attested: true, member: false } }])
    expect(await ok.api.joiningStatus()).toEqual({ required: { terms: '1.0' }, adultAttested: true, member: false })
    expect(ok.calls).toEqual([{ fn: 'app_joining_status', args: undefined }])
    const none = fakeClient([{ data: { required: null, adult_attested: false, member: false } }])
    expect(await none.api.joiningStatus()).toEqual({ required: null, adultAttested: false, member: false })
    const missing = fakeClient([{ error: { code: 'PGRST202', message: 'Could not find the function public.app_joining_status without parameters in the schema cache' } }])
    expect(await missing.api.joiningStatus()).toBeNull()
    for (const data of [null, 'x', [1]]) expect(await fakeClient([{ data }]).api.joiningStatus()).toBeNull()
    const failed = fakeClient([{ error: { code: 'XX000', message: 'boom' } }])
    await expect(failed.api.joiningStatus()).rejects.toBeInstanceOf(AppApiError)
  })

  it('finishing joining sends the code, the 18+ wording and the documents shown, and reads only known outcomes', async () => {
    const { api, calls } = fakeClient([{ data: 'active' }])
    expect(await api.finishJoining({ code: ' 0123456789ABCDEF ', adult: true, policyWording: 'joining-v1', versions: { terms: '1.0' } })).toBe('active')
    expect(calls).toEqual([
      {
        fn: 'app_finish_joining',
        args: { p_code: '0123456789abcdef', p_adult_attested: true, p_adult_wording: 'adult-v2', p_policy_wording: 'joining-v1', p_policy_versions: { terms: '1.0' } },
      },
    ])
    for (const o of ['full', 'paused', 'invalid', 'referrer_limit', 'closed', 'link_required', 'not_confirmed', 'adult_required', 'revoked', 'expired'] as const) {
      expect(await fakeClient([{ data: o }]).api.finishJoining({ code: null, adult: false, policyWording: 'joining-v1', versions: null }), o).toBe(o)
    }
    expect(await fakeClient([{ data: 'ACTIVE' }]).api.finishJoining({ code: null, adult: true, policyWording: 'joining-v1', versions: null })).toBe('retry')
    const blank = fakeClient([{ data: 'link_required' }])
    await blank.api.finishJoining({ code: '  ', adult: true, policyWording: 'joining-v1', versions: null })
    expect(blank.calls[0].args.p_code).toBeNull()
    await expect(fakeClient([{ error: { code: 'P0001', message: 'versions_changed' } }]).api.finishJoining({ code: 'x', adult: true, policyWording: 'joining-v1', versions: {} })).rejects.toMatchObject({ code: 'versions_changed' })
  })

  it('saves the profile through app_set_profile (never a direct table update), trimmed', async () => {
    const { api, calls } = fakeClient([{ data: null }])
    await api.saveProfile({ username: ' mia ', displayName: '  Mia Chen ' })
    expect(calls).toEqual([{ fn: 'app_set_profile', args: { p_username: 'mia', p_display_name: 'Mia Chen' } }])
  })

  it('a refused profile save without membership surfaces as no_pilot_access', async () => {
    const { api } = fakeClient([{ error: { code: 'P0001', message: 'no_pilot_access', details: 'Your pilot access is not active.' } }])
    await expect(api.saveProfile({ username: 'mia', displayName: 'Mia' })).rejects.toMatchObject({ code: 'no_pilot_access' })
  })

  it('a taken username still says it is taken', async () => {
    const { api } = fakeClient([{ error: { code: '23505', message: 'duplicate key value violates unique constraint "profiles_username_unique"' } }])
    await expect(api.saveProfile({ username: 'mia', displayName: 'Mia' })).rejects.toBeInstanceOf(AppApiError)
    const { api: api2 } = fakeClient([{ error: { code: '23505', message: 'duplicate key value violates unique constraint "profiles_username_unique"' } }])
    await expect(api2.saveProfile({ username: 'mia', displayName: 'Mia' })).rejects.toMatchObject({ code: 'username_taken' })
  })
})

// What PostgREST answers when the membership functions don't exist yet (a
// database before 20261122000000): PGRST202, naming the exact function.
const NO_ACCESS_FN = { code: 'PGRST202', message: 'Could not find the function public.app_access_state without parameters in the schema cache', details: '', hint: null }
const NO_SET_PROFILE_FN = {
  code: 'PGRST202',
  message: 'Could not find the function public.app_set_profile(p_display_name, p_username) in the schema cache',
  details: 'Searched for the function public.app_set_profile with parameters p_display_name, p_username or with a single unnamed json/jsonb parameter, but no matches were found in the schema cache.',
  hint: null,
}

describe('before the membership migration (compatibility, never a bypass)', () => {
  it('recognises only a definite "function not found" for that exact function', () => {
    expect(isMissingFunction(NO_ACCESS_FN, 'app_access_state')).toBe(true)
    expect(isMissingFunction(NO_SET_PROFILE_FN, 'app_set_profile')).toBe(true)
    // Not the same function, not PGRST202, or not a "not found" message: never.
    expect(isMissingFunction(NO_ACCESS_FN, 'app_set_profile')).toBe(false)
    expect(isMissingFunction({ ...NO_ACCESS_FN, message: 'Could not find the function public.app_access_states without parameters in the schema cache' }, 'app_access_state')).toBe(false)
    expect(isMissingFunction({ code: 'PGRST203', message: NO_ACCESS_FN.message }, 'app_access_state')).toBe(false)
    expect(isMissingFunction({ code: '42501', message: 'permission denied for function app_access_state' }, 'app_access_state')).toBe(false)
    expect(isMissingFunction({ code: 'P0001', message: 'no_pilot_access' }, 'app_access_state')).toBe(false)
    expect(isMissingFunction({ code: 'PGRST202', message: 'see: Could not find the function public.app_access_state' }, 'app_access_state')).toBe(false)
    expect(isMissingFunction(null, 'app_access_state')).toBe(false)
  })

  it('a database without the gate yet: every signed-in account is active (pre-gate), as the database itself treats it', async () => {
    const { api } = fakeClient([{ error: NO_ACCESS_FN }])
    expect(await api.accessState()).toEqual({ status: 'active', expiresAt: null, preGate: true })
  })

  it('any other failure is a failure, never access', async () => {
    for (const error of [
      { code: '42501', message: 'permission denied for function app_access_state' },
      { code: 'P0001', message: 'not_signed_in' },
      { code: 'PGRST000', message: 'Could not connect to the database' },
      { code: '57014', message: 'canceling statement due to statement timeout' },
      { code: 'PGRST202', message: 'Could not find the function public.app_other without parameters in the schema cache' },
      NETWORK,
    ]) {
      const { api } = fakeClient([{ error }])
      await expect(api.accessState(), error.message).rejects.toBeInstanceOf(AppApiError)
    }
    const thrown = fakeClient([new Error('socket hang up')])
    await expect(thrown.api.accessState()).rejects.toThrow()
  })

  it('an unexpected reply is never access', async () => {
    for (const data of [null, {}, 'active', [{}], [{ status: 'ACTIVE' }], [{ status: true }], [{ status: 'admin' }]]) {
      const { api } = fakeClient([{ data }, { data: 'link_required' }])
      expect((await api.accessState()).status, JSON.stringify(data)).toBe('none')
    }
    const { api } = fakeClient([{ data: [{ status: 'active', expires_at: 12345 }] }])
    expect(await api.accessState()).toEqual({ status: 'active', expiresAt: null })
  })

  it('profile setup falls back to the own-row update only when app_set_profile does not exist', async () => {
    const { api, calls } = fakeClient([{ error: NO_SET_PROFILE_FN }, { data: null }])
    await api.saveProfile({ username: ' mia ', displayName: ' Mia ' })
    expect(calls).toEqual([
      { fn: 'app_set_profile', args: { p_username: 'mia', p_display_name: 'Mia' } },
      { fn: 'update profiles', args: { username: 'mia', display_name: 'Mia', id: 'u1' } },
    ])
  })

  it('profile setup never falls back on any other error (no_pilot_access, permission, network, timeout)', async () => {
    for (const error of [
      { code: 'P0001', message: 'no_pilot_access' },
      { code: '42501', message: 'permission denied for function app_set_profile' },
      { code: 'PGRST000', message: 'Could not connect to the database' },
      NETWORK,
    ]) {
      const { api, calls } = fakeClient([{ error }])
      await expect(api.saveProfile({ username: 'mia', displayName: 'Mia' })).rejects.toBeInstanceOf(AppApiError)
      expect(calls.map((c) => c.fn), error.message).toEqual(['app_set_profile'])
    }
  })
})

// Profile details (20261123000000): a database without them answers PGRST202
// for the exact function, and only then does the app fall back.
const missing = (fn: string, params = '') => ({
  code: 'PGRST202',
  message: params ? `Could not find the function public.${fn}(${params}) in the schema cache` : `Could not find the function public.${fn} without parameters in the schema cache`,
  details: '',
  hint: null,
})

describe('profile details (20261123000000)', () => {
  it('saves all four fields through app_set_profile_details, trimmed, empty as null', async () => {
    const { api, calls } = fakeClient([{ data: null }])
    await api.saveDetails({ identity: 'both', bio: '  Hi  ', followReason: '   ', topics: ['food'] })
    expect(calls).toEqual([{ fn: 'app_set_profile_details', args: { p_identity: 'both', p_bio: 'Hi', p_follow_reason: null, p_topics: ['food'] } }])
  })

  it('maps rows, and never trusts an unknown identity', async () => {
    const { api } = fakeClient([
      { data: [{ identity: 'creator', bio: 'Bio', follow_reason: 'Why', topics: ['food', 'music'], onboarded: true }] },
      { data: [{ identity: 'admin', bio: '', follow_reason: null, topics: 'food', onboarded: false }] },
      { data: [{ identity: 'fan', bio: null, follow_reason: null, topics: [] }] },
      { data: [] },
    ])
    expect(await api.myDetails()).toEqual({ identity: 'creator', bio: 'Bio', followReason: 'Why', topics: ['food', 'music'], onboarded: true })
    expect(await api.myDetails()).toEqual({ identity: null, bio: null, followReason: null, topics: [], onboarded: false })
    expect(await api.memberDetails('c1')).toEqual({ identity: 'fan', bio: null, followReason: null, topics: [] })
    expect(await api.memberDetails('gone')).toBeNull()
  })

  it('Discover sends the interest and reads shared interests; without the new function it uses the original Discover', async () => {
    const row = { id: 'c1', username: 'c', display_name: 'C', post_count: '2', follower_count: 1, followed_by_me: false, in_my_clique: false }
    const { api, calls } = fakeClient([
      { data: [{ ...row, identity: 'creator', bio: 'B', follow_reason: null, topics: ['food'], shared_topics: 1 }] },
      { error: missing('app_discover_people', 'p_limit, p_query, p_topic') },
      { data: [row] },
    ])
    expect((await api.discover(' cook ', 'food'))[0]).toMatchObject({ postCount: 2, sharedTopics: 1, details: { identity: 'creator', bio: 'B', topics: ['food'] } })
    const old = await api.discover('cook', 'food')
    expect(old[0].details).toBeUndefined()
    expect(calls.map((c) => c.fn)).toEqual(['app_discover_people', 'app_discover_people', 'app_discover'])
    expect(calls[0].args).toEqual({ p_query: 'cook', p_topic: 'food', p_limit: 30 })
    expect(calls[2].args).toEqual({ p_query: 'cook', p_limit: 30 })
  })

  it('on a database without profile details, everything degrades to "not there", never to an error or a bypass', async () => {
    const { api } = fakeClient([
      { error: missing('app_topics') },
      { error: missing('app_my_details') },
      { error: missing('app_member_details', 'p_member') },
      { error: missing('app_suggested_creators', 'p_limit') },
      { error: missing('app_set_profile_details', 'p_bio, p_follow_reason, p_identity, p_topics') },
    ])
    expect(await api.topics()).toBeNull()
    expect(await api.myDetails()).toBeNull()
    expect(await api.memberDetails('c1')).toBeNull()
    expect(await api.suggested()).toEqual([])
    await expect(api.saveDetails({ identity: 'fan', bio: null, followReason: null, topics: [] })).rejects.toMatchObject({ code: 'not_available' })
  })

  it('any other failure stays a failure (no_pilot_access, another function, network)', async () => {
    for (const error of [{ code: 'P0001', message: 'no_pilot_access' }, missing('app_topicsx'), NETWORK]) {
      const { api } = fakeClient([{ error }, { error }, { error }])
      await expect(api.topics(), error.message).rejects.toBeInstanceOf(AppApiError)
      await expect(api.myDetails()).rejects.toBeInstanceOf(AppApiError)
      await expect(api.suggested()).rejects.toBeInstanceOf(AppApiError)
    }
    const { api } = fakeClient([{ error: { code: 'P0001', message: 'too_many_topics' } }])
    await expect(api.saveDetails({ identity: null, bio: null, followReason: null, topics: [] })).rejects.toMatchObject({ code: 'too_many_topics' })
  })
})

// Profile pictures (the avatar Edge Function). With the function missing or
// failing, links are simply absent (initials) and saving says why; nothing throws into the app.
describe('profile pictures when the avatar function is unavailable', () => {
  function pictureClient(answer: { data?: unknown; status?: number; body?: unknown } | Error) {
    const calls: string[] = []
    const client = {
      functions: {
        async invoke(name: string) {
          calls.push(name)
          if (answer instanceof Error) return { data: null, error: answer }
          if (answer.status && answer.status >= 400) {
            return { data: null, error: { name: 'FunctionsHttpError', context: new Response(JSON.stringify(answer.body ?? {}), { status: answer.status }) } }
          }
          return { data: answer.data ?? null, error: null }
        },
      },
      storage: { from: () => ({ getPublicUrl: () => ({ data: { publicUrl: 'https://staging.example/storage/v1/object/public/avatars/x' } }) }) },
    }
    return { api: createSupabaseApi(client as unknown as SupabaseClient, 'u1'), calls }
  }

  it('links: a missing function, a server error or a network failure all mean "no pictures" (initials)', async () => {
    for (const answer of [{ status: 404, body: 'Function not found' }, { status: 503, body: { error: 'unavailable' } }, { status: 500 }, new Error('Failed to fetch')]) {
      const { api } = pictureClient(answer)
      expect(await api.avatarLinks(['c1', 'c2'])).toEqual({})
    }
  })

  it('links: valid answers become full links on the project; anything else is ignored', async () => {
    const { api } = pictureClient({ data: { avatars: { c1: { url: '/object/sign/avatars/c1/a.jpg?token=t', updatedAt: null }, c2: { url: 'https://evil.example/x.jpg' } } } })
    expect(await api.avatarLinks(['c1', 'c2'])).toEqual({ c1: { url: 'https://staging.example/storage/v1/object/sign/avatars/c1/a.jpg?token=t', updatedAt: null } })
  })

  it('saving and removing explain what went wrong, with known codes only', async () => {
    const cases: Array<[{ status: number; body?: unknown } | Error, string]> = [
      [{ status: 404, body: 'Function not found' }, 'not_available'],
      [{ status: 503, body: { error: 'unavailable' } }, 'not_available'],
      [{ status: 429, body: { error: 'rate_limited' } }, 'avatar_limit'],
      [{ status: 422, body: { error: 'not_jpeg' } }, 'not_jpeg'],
      [{ status: 413, body: { error: 'too_large' } }, 'photo_too_large'],
      [{ status: 401, body: { error: 'not_signed_in' } }, 'not_signed_in'],
      [{ status: 400, body: { error: 'some internal detail' } }, 'unknown'],
      [{ status: 502 }, 'storage_unavailable'],
      // No answer at all, while the device is online: the media service, not the member's connection.
      [new Error('Failed to fetch'), 'media_unreachable'],
    ]
    for (const [answer, code] of cases) {
      const up = pictureClient(answer)
      await expect(up.api.uploadAvatar(new Blob(['x'], { type: 'image/jpeg' }))).rejects.toMatchObject({ code })
      const rm = pictureClient(answer)
      await expect(rm.api.removeAvatar()).rejects.toMatchObject({ code })
    }
  })
})

describe('foundation v2 (20261130000000): complete paging, adult confirmation, referral links', () => {
  const row = (id: string, at: string, inClique = false) => ({
    id, author_id: 'c1', author_username: 'c1', author_display_name: 'C1', body: 'x', created_at: at,
    like_count: 0, comment_count: 0, liked_by_me: false, author_in_my_clique: inClique, is_mine: false, media: null,
  })
  const MISSING = (fn: string) => ({ code: 'PGRST202', message: `Could not find the function public.${fn}(p_before_at, p_before_id, p_filter, p_limit) in the schema cache` })

  it('pages Home with reposts on (activity, id) with the face filter (20261202000000)', async () => {
    const { api, calls } = fakeClient([{ data: [{ ...row('p2', '2026-11-30T12:00:00Z'), activity_at: '2026-11-30T13:00:00Z', reposted_by_id: 'r1', reposted_by_username: 'rae', reposted_by_display_name: 'Rae' }] }])
    const posts = await api.feed({ createdAt: '2026-11-30T14:00:00Z', id: 'p3' }, 'all')
    expect(posts.map((p) => [p.id, p.activityAt, p.repostedBy?.username])).toEqual([['p2', '2026-11-30T13:00:00Z', 'rae']])
    expect(calls).toEqual([{ fn: 'app_feed_items_page', args: { p_before_at: '2026-11-30T14:00:00Z', p_before_id: 'p3', p_limit: 20, p_filter: 'all' } }])
  })

  it('before content, pages Home on (created_at, id) with the face filter', async () => {
    const { api, calls } = fakeClient([{ error: MISSING('app_feed_items_page') }, { data: [row('p2', '2026-11-30T12:00:00Z')] }])
    const posts = await api.feed({ createdAt: '2026-11-30T12:00:00Z', id: 'p3' }, 'clique')
    expect(posts.map((p) => p.id)).toEqual(['p2'])
    expect(calls[1]).toEqual({ fn: 'app_feed_page', args: { p_before_at: '2026-11-30T12:00:00Z', p_before_id: 'p3', p_limit: 20, p_filter: 'clique' } })
  })

  it('before the migration, falls back to time-only paging and filters My Clique in the app', async () => {
    const { api, calls } = fakeClient([{ error: MISSING('app_feed_items_page') }, { error: MISSING('app_feed_page') }, { data: [row('a', '2026-11-30T12:00:00Z', true), row('b', '2026-11-30T11:00:00Z', false)] }])
    const posts = await api.feed(undefined, 'clique')
    expect(posts.map((p) => p.id)).toEqual(['a'])
    expect(calls[2]).toEqual({ fn: 'app_feed', args: { p_before: null, p_limit: 20 } })
  })

  it('any other paging error is reported, never silently downgraded', async () => {
    const { api } = fakeClient([{ error: { code: 'P0001', message: 'invalid_cursor' } }])
    await expect(api.feed({ createdAt: 'x', id: 'y' })).rejects.toBeInstanceOf(AppApiError)
  })

  it('pages a member\'s posts on (created_at, id)', async () => {
    const { api, calls } = fakeClient([{ data: [] }])
    await api.memberPosts('m1', { createdAt: '2026-11-30T12:00:00Z', id: 'p1' })
    expect(calls).toEqual([{ fn: 'app_member_posts_page', args: { p_member: 'm1', p_before_at: '2026-11-30T12:00:00Z', p_before_id: 'p1', p_limit: 20 } }])
  })

  it('records the adult confirmation with the wording version', async () => {
    const { api, calls } = fakeClient([{ data: '2026-11-30T12:00:00Z' }])
    await api.attestAdult()
    expect(calls).toEqual([{ fn: 'app_attest_adult', args: { p_wording_version: 'adult-v2' } }])
  })

  it('reads the personal referral code, or nothing before the migration', async () => {
    expect(await fakeClient([{ data: '0123456789abcdef' }]).api.myReferralCode()).toBe('0123456789abcdef')
    expect(await fakeClient([{ error: { code: 'PGRST202', message: 'Could not find the function public.app_my_referral_link without parameters in the schema cache' } }]).api.myReferralCode()).toBeNull()
  })
})

describe('a media function that never answers is not blamed on the connection', () => {
  function mediaClient(error: unknown) {
    const client = {
      functions: { invoke: async () => ({ data: null, error }) },
      storage: { from: () => ({ getPublicUrl: () => ({ data: { publicUrl: 'https://staging.example/storage/v1/object/public/x/x' } }) }) },
    }
    return createSupabaseApi(client as unknown as SupabaseClient, 'u1')
  }
  const fetchFailed = Object.assign(new Error('Failed to send a request to the Edge Function'), { name: 'FunctionsFetchError', context: new TypeError('Failed to fetch') })

  it('online: photo, avatar and video calls say the media service did not answer, and text posting is unaffected', async () => {
    const warn = console.warn
    const seen: string[] = []
    console.warn = (m: string) => void seen.push(m)
    try {
      const api = mediaClient(fetchFailed)
      await expect(api.uploadPhoto(new Blob(['x'], { type: 'image/jpeg' }))).rejects.toMatchObject({ code: 'media_unreachable' })
      await expect(api.uploadAvatar(new Blob(['x'], { type: 'image/jpeg' }))).rejects.toMatchObject({ code: 'media_unreachable' })
      expect(await api.photoLinks(['p1'])).toEqual({})
      expect(await api.avatarLinks(['c1'])).toEqual({})
    } finally {
      console.warn = warn
    }
    // The console says which function and from which address, never a token or a response body.
    expect(seen.some((m) => /post-media photo media function did not answer from /.test(m))).toBe(true)
    expect(seen.some((m) => /avatar urls media function did not answer/.test(m))).toBe(true)
    expect(seen.join(' ')).not.toMatch(/Bearer|eyJ/)
  })

  it('offline: the same failure asks the member to check the connection', async () => {
    const desc = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
    Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { onLine: false } })
    try {
      await expect(mediaClient(fetchFailed).uploadPhoto(new Blob(['x'], { type: 'image/jpeg' }))).rejects.toMatchObject({ code: 'network' })
    } finally {
      if (desc) Object.defineProperty(globalThis, 'navigator', desc)
      else delete (globalThis as { navigator?: unknown }).navigator
    }
  })
})

// The deletion register (docs/RECOVERY.md): a completed deletion or restore is
// reported to the post-media log at once; the deletion never waits for it or fails because of it.
describe('reporting deletions right away', () => {
  function reportingClient(invoke: () => Promise<unknown>) {
    const invoked: string[] = []
    const rpcs: string[] = []
    const client = {
      async rpc(fn: string) {
        rpcs.push(fn)
        return { data: null, error: null }
      },
      functions: {
        invoke(name: string) {
          invoked.push(name)
          return invoke()
        },
      },
    }
    return { api: createSupabaseApi(client as unknown as SupabaseClient, 'u1'), invoked, rpcs }
  }

  it('after a member deletes a post or comment, and after moderator and founder removals, it asks post-media to report', async () => {
    const { api, invoked, rpcs } = reportingClient(async () => ({ data: { reported: 1 }, error: null }))
    await api.deletePost('p1')
    await api.deleteComment('c1')
    await api.modRestore('r1')
    expect(rpcs).toEqual(['app_delete_post', 'app_delete_comment', 'app_mod_restore'])
    expect(invoked).toEqual(['post-media/deletions', 'post-media/deletions', 'post-media/deletions'])
  })

  it('does not report after calls that delete nothing', async () => {
    const { api, invoked } = reportingClient(async () => ({ data: null, error: null }))
    await api.modDismiss('r1')
    expect(invoked).toEqual([])
  })

  it('a failed or unavailable report never fails the deletion', async () => {
    const rejected = reportingClient(() => Promise.reject(new Error('Failed to fetch')))
    await rejected.api.deletePost('p1') // rejects the test if the deletion fails
    const thrown = reportingClient(() => {
      throw new Error('functions unavailable')
    })
    await thrown.api.deleteComment('c1')
  })

  it('covers every function that deletes or restores an account, post or comment', () => {
    expect([...DELETION_REGISTER_RPCS].sort()).toEqual([
      'app_delete_comment', 'app_delete_post', 'app_founder_delete_member', 'app_mod_decide_appeal',
      'app_mod_enforce', 'app_mod_hide', 'app_mod_lift', 'app_mod_restore',
    ])
  })
})

describe('progression (20261217000000)', () => {
  it('reads a switched-off answer as disabled, and an enabled one with null targets kept null', () => {
    expect(toMyProgress({ enabled: false })).toEqual({ enabled: false })
    expect(toMyProgress({})).toEqual({ enabled: false })
    const p = toMyProgress({
      enabled: true,
      good_standing: false,
      creator: { status: 'under_review', qualified_at: null, goals_since: '2026-11-26T00:00:00Z', steps: [{ metric: 'original_posts', value: 3, target: null }] },
      consumer: { status: 'qualified', qualified_at: '2026-11-26T00:00:00Z', steps: [{ metric: 'shares', value: '2', target: 1 }] },
      notices: [{ kind: 'hold', message: 'Being checked.', since: '2026-11-26T00:00:00Z', scope: 'account' }],
      earnings: {
        creator: { accumulated_cents: 4000, locked_cents: 2000, paused_cents: 2000, eligible_cents: 0, settled_cents: 0 },
        consumer: { accumulated_cents: '500', locked_cents: 0, eligible_cents: 500, settled_cents: 0 },
      },
    })
    expect(p).toEqual({
      enabled: true,
      goodStanding: false,
      creator: { status: 'under_review', qualifiedAt: null, goalsSince: '2026-11-26T00:00:00Z', steps: [{ metric: 'original_posts', value: 3, target: null }] },
      consumer: { status: 'qualified', qualifiedAt: '2026-11-26T00:00:00Z', goalsSince: null, steps: [{ metric: 'shares', value: 2, target: 1 }] },
      notices: [{ kind: 'hold', message: 'Being checked.', since: '2026-11-26T00:00:00Z', scope: 'account', audience: null }],
      earnings: {
        creator: { accumulatedCents: 4000, lockedCents: 2000, pausedCents: 2000, eligibleCents: 0, settledCents: 0 },
        consumer: { accumulatedCents: 500, lockedCents: 0, pausedCents: 0, eligibleCents: 500, settledCents: 0 },
      },
    })
  })
})

describe('Connection progression (SP-GAM-002)', () => {
  const missing = (fn: string, params = '') => ({
    code: 'PGRST202',
    message: params ? `Could not find the function public.${fn}(${params}) in the schema cache` : `Could not find the function public.${fn} without parameters in the schema cache`,
    details: '',
    hint: '',
  })

  it('reads the Connection Score, levels and next milestone from app_connection_progress', async () => {
    const { api, calls } = fakeClient([
      {
        data: {
          score: 1234,
          today: 12,
          level: 3,
          level_name: 'Contributor',
          next_level: 4,
          next_name: 'Influencer',
          next_threshold: 2500,
          remaining: 1266,
          progress_pct: 36,
          qualification_target: 2500,
          clique_multiplier: 5,
          levels: [
            { level: 2, name: 'Connector', threshold: 100 },
            { level: 1, name: 'Member', threshold: 0 },
          ],
        },
      },
    ])
    expect(await api.connectionProgress()).toMatchObject({
      score: 1234,
      today: 12,
      level: 3,
      levelName: 'Contributor',
      nextLevel: 4,
      nextName: 'Influencer',
      nextThreshold: 2500,
      remaining: 1266,
      progressPct: 36,
      qualificationTarget: 2500,
      cliqueMultiplier: 5,
      levels: [
        { level: 1, name: 'Member', threshold: 0 },
        { level: 2, name: 'Connector', threshold: 100 },
      ],
    })
    expect(calls).toEqual([{ fn: 'app_connection_progress', args: undefined }])
  })

  it('keeps the top level as nulls, and clamps progress', async () => {
    const { api } = fakeClient([
      { data: { score: 30000, today: 0, level: 6, level_name: 'Champion', next_level: null, next_name: null, next_threshold: null, remaining: null, progress_pct: 140, levels: [] } },
    ])
    expect(await api.connectionProgress()).toMatchObject({ level: 6, nextLevel: null, nextName: null, nextThreshold: null, remaining: null, progressPct: 100 })
  })

  it('reads the points schedule and the latest award', async () => {
    const { api, calls } = fakeClient([
      {
        data: [
          { action: 'like', label: 'Like', general: 1, clique: 5, daily_limit: 50 },
          { action: 'qualified_referral', label: 'Qualified referral', general: 20, clique: null, daily_limit: null },
        ],
      },
      { data: { status: 'recognized', points: 15, clique: true } },
      { data: { status: 'pending_review', points: 2, clique: false } },
      { data: { status: 'something_else', points: 9 } },
      { data: null },
    ])
    expect(await api.pointsSchedule()).toEqual([
      { action: 'like', label: 'Like', general: 1, clique: 5, dailyLimit: 50 },
      { action: 'qualified_referral', label: 'Qualified referral', general: 20, clique: null, dailyLimit: null },
    ])
    expect(await api.latestAward('post-1', 'meaningful_comment')).toEqual({ status: 'recognized', points: 15, clique: true })
    expect(await api.latestAward('post-1', 'save')).toEqual({ status: 'pending_review', points: 2, clique: false })
    expect(await api.latestAward('post-1', 'save')).toEqual({ status: 'none', points: 9, clique: false })
    expect(await api.latestAward('post-1', 'like')).toEqual({ status: 'none', points: 0, clique: false })
    expect(calls[1]).toEqual({ fn: 'app_latest_award', args: { p_post: 'post-1', p_action: 'meaningful_comment' } })
  })

  it("reads another member's score and level, and null when profile scores are off", async () => {
    const { api, calls } = fakeClient([{ data: { score: 640, level: 3, level_name: 'Contributor', next_threshold: 2500, progress_pct: 7 } }, { data: null }])
    expect(await api.memberConnection('m1')).toEqual({ score: 640, level: 3, levelName: 'Contributor', nextThreshold: 2500, progressPct: 7 })
    expect(await api.memberConnection('m2')).toBeNull()
    expect(calls.map((c) => c.args)).toEqual([{ p_member: 'm1' }, { p_member: 'm2' }])
  })

  it('reads the referral journey as counts only', async () => {
    const { api } = fakeClient([
      { data: { registered: 5, email_verified: 4, pending_qualification: 2, qualified_pending_review: 1, points_awarded: 1, rejected: 0 } },
    ])
    expect(await api.myReferralJourney()).toEqual({ registered: 5, emailVerified: 4, pendingQualification: 2, qualifiedPendingReview: 1, pointsAwarded: 1, rejected: 0 })
  })

  it('returns null for each function that is not deployed yet, and still reports other errors', async () => {
    const { api } = fakeClient([
      { error: missing('app_connection_progress') },
      { error: missing('app_points_schedule') },
      { error: missing('app_latest_award', 'p_action, p_post') },
      { error: missing('app_member_connection', 'p_member') },
      { error: missing('app_my_referral_journey') },
      { error: { code: '42501', message: 'permission denied', details: '', hint: '' } },
      // Another function missing is not this one.
      { error: missing('app_something_else') },
    ])
    expect(await api.connectionProgress()).toBeNull()
    expect(await api.pointsSchedule()).toBeNull()
    expect(await api.latestAward('p', 'like')).toBeNull()
    expect(await api.memberConnection('m')).toBeNull()
    expect(await api.myReferralJourney()).toBeNull()
    await expect(api.connectionProgress()).rejects.toBeInstanceOf(AppApiError)
    await expect(api.pointsSchedule()).rejects.toBeInstanceOf(AppApiError)
  })
})

describe('the Connection Economy (SP-GAM-003)', () => {
  const missing = (fn: string, params: string) => ({ code: 'PGRST202', message: `Could not find the function public.${fn}(${params}) in the schema cache`, details: '', hint: '' })
  const TOKEN = '6f1c2b8a-4d3e-4f5a-9b7c-1d2e3f4a5b6c'

  it('reads the one-currency fields of app_connection_progress, and defaults them on an older answer', async () => {
    const { api } = fakeClient([
      {
        data: {
          score: 2600,
          today: 30,
          this_month: 410,
          daily_limit: 200,
          level: 4,
          level_name: 'Influencer',
          qualification_target: 2500,
          meets_qualification_target: true,
          unified_economy: true,
          unsettled: 410,
          settled: 2190,
          on_hold: 12,
          qualified: false,
          qualification_state: 'eligible_awaiting_review',
          eligibility_paused: false,
          settled_locked_cents: 1240,
          settled_unlocked_cents: 0,
          on_hold_cents: 30,
          levels: [],
        },
      },
      { data: { score: 5, level: 1, level_name: 'Member', qualification_state: 'something_new' } },
    ])
    expect(await api.connectionProgress()).toMatchObject({
      thisMonth: 410,
      dailyLimit: 200,
      meetsQualificationTarget: true,
      unifiedEconomy: true,
      unsettled: 410,
      settled: 2190,
      onHold: 12,
      qualified: false,
      qualificationState: 'eligible_awaiting_review',
      eligibilityPaused: false,
      settledLockedCents: 1240,
      settledUnlockedCents: 0,
      onHoldCents: 30,
    })
    expect(await api.connectionProgress()).toMatchObject({ thisMonth: 0, dailyLimit: 0, unifiedEconomy: false, qualified: false, qualificationState: null, onHold: 0 })
  })

  it('reads held and limit_reached awards, including video completions', async () => {
    const { api, calls } = fakeClient([{ data: { status: 'held', points: 3, clique: false } }, { data: { status: 'limit_reached', points: 0, clique: false } }])
    expect(await api.latestAward('p', 'video_completion')).toEqual({ status: 'held', points: 3, clique: false })
    expect(await api.latestAward('p', 'save')).toEqual({ status: 'limit_reached', points: 0, clique: false })
    expect(calls[0].args).toEqual({ p_post: 'p', p_action: 'video_completion' })
  })

  it('starts and reports a video session', async () => {
    const { api, calls } = fakeClient([
      { data: { session: 'sess-1', eligible: true, duration_ms: 20000, required_ms: 18000, min_seconds: 10 } },
      { data: { session: null, eligible: false, reason: 'too_short' } },
      { data: { status: 'recognized', coverage_pct: 92.5, points: 15, clique: true } },
      { data: { status: 'recorded', coverage_pct: 40 } },
    ])
    expect(await api.videoSessionStart('p1')).toEqual({ eligible: true, session: 'sess-1', durationMs: 20000, requiredMs: 18000, minSeconds: 10 })
    expect(await api.videoSessionStart('p2')).toEqual({ eligible: false, reason: 'too_short' })
    expect(await api.videoSessionReport('sess-1', [[0, 4000]], true)).toEqual({ status: 'recognized', coveragePct: 92.5, points: 15, clique: true })
    expect(await api.videoSessionReport('sess-1', [], false)).toEqual({ status: 'recorded', coveragePct: 40, points: 0, clique: false })
    expect(calls.map((c) => c.args)).toEqual([
      { p_post: 'p1' },
      { p_post: 'p2' },
      { p_session: 'sess-1', p_intervals: [[0, 4000]], p_final: true },
      { p_session: 'sess-1', p_intervals: [], p_final: false },
    ])
  })

  it('gets a share token and reports an opened shared link', async () => {
    const { api, calls } = fakeClient([{ data: TOKEN }, { data: 'not a token' }, { data: { post: 'post-1' } }, { data: { post: null } }])
    expect(await api.shareLink('post-1', 'copy_link')).toBe(TOKEN)
    expect(await api.shareLink('post-1', 'share_sheet')).toBeNull()
    expect(await api.openShared(TOKEN)).toEqual({ post: 'post-1' })
    expect(await api.openShared(TOKEN)).toEqual({ post: null })
    expect(calls.map((c) => [c.fn, c.args])).toEqual([
      ['app_share_link', { p_post: 'post-1', p_channel: 'copy_link' }],
      ['app_share_link', { p_post: 'post-1', p_channel: 'share_sheet' }],
      ['app_open_shared', { p_token: TOKEN }],
      ['app_open_shared', { p_token: TOKEN }],
    ])
  })

  it('PTS-2: sends each video part with its speed, and falls back to [start, end] where the database refuses speeds', async () => {
    const { api, calls } = fakeClient([
      { data: { status: 'recorded', coverage_pct: 20 } },
      { error: { code: 'P0001', message: 'invalid_request', details: '', hint: '' } },
      { data: { status: 'recorded', coverage_pct: 40 } },
      { data: { status: 'recorded', coverage_pct: 60 } },
      { error: { code: 'P0001', message: 'invalid_request', details: '', hint: '' } },
    ])
    expect(await api.videoSessionReport('s', [[0, 3000, 1.5]], false)).toMatchObject({ status: 'recorded', coveragePct: 20 })
    expect(calls[0].args).toEqual({ p_session: 's', p_intervals: [[0, 3000, 1.5]], p_final: false })
    // A database without 20270126800000: refused before anything is recorded, sent again without the speed.
    expect(await api.videoSessionReport('s', [[3000, 6000, 1.5]], false)).toMatchObject({ status: 'recorded', coveragePct: 40 })
    expect(calls[1].args).toEqual({ p_session: 's', p_intervals: [[3000, 6000, 1.5]], p_final: false })
    expect(calls[2].args).toEqual({ p_session: 's', p_intervals: [[3000, 6000]], p_final: false })
    // And from then on without the speed, in one call.
    expect(await api.videoSessionReport('s', [[6000, 9000, 1]], false)).toMatchObject({ status: 'recorded', coveragePct: 60 })
    expect(calls[3].args).toEqual({ p_session: 's', p_intervals: [[6000, 9000]], p_final: false })
    // Any other refusal is not retried.
    await expect(api.videoSessionReport('s', [[9000, 9500]], false)).rejects.toBeInstanceOf(AppApiError)
    expect(calls).toHaveLength(5)
  })

  it('returns null for each function that is not deployed yet', async () => {
    const { api } = fakeClient([
      { error: missing('app_video_session_start', 'p_post') },
      { error: missing('app_video_session_report', 'p_final, p_intervals, p_session') },
      { error: missing('app_share_link', 'p_channel, p_post') },
      { error: missing('app_open_shared', 'p_token') },
      { error: { code: 'P0001', message: 'rate_limited', details: '', hint: '' } },
    ])
    expect(await api.videoSessionStart('p')).toBeNull()
    expect(await api.videoSessionReport('s', [], true)).toBeNull()
    expect(await api.shareLink('p', 'copy_link')).toBeNull()
    expect(await api.openShared(TOKEN)).toBeNull()
    await expect(api.videoSessionStart('p')).rejects.toBeInstanceOf(AppApiError)
  })
})

// SP-UX-001 baseline (20261231400000): milestones, the Shared list, progressive Discovery, aggregate insights.
describe('SP-UX-001 baseline (20261231400000)', () => {
  it('reads and records milestones; null before the migration', async () => {
    const { api, calls } = fakeClient([
      { data: { welcome_completed_at: null, tour_completed_at: null, tour_dismissed_at: null } },
      { data: { welcome_completed_at: '2026-12-01T10:00:00Z', tour_completed_at: null, tour_dismissed_at: null } },
      { error: missing('app_my_milestones') },
    ])
    expect(await api.myMilestones()).toEqual({ welcomeCompletedAt: null, tourCompletedAt: null, tourDismissedAt: null })
    expect(await api.markMilestone('welcome_completed')).toEqual({ welcomeCompletedAt: '2026-12-01T10:00:00Z', tourCompletedAt: null, tourDismissedAt: null })
    expect(await api.myMilestones()).toBeNull()
    expect(calls[1]).toEqual({ fn: 'app_mark_milestone', args: { p_kind: 'welcome_completed' } })
  })

  it('pages the Shared list on the share time and maps Discovery tiers', async () => {
    const post = { id: 'p1', author_id: 'c1', author_username: 'c', author_display_name: 'C', body: 'B', created_at: '2026-12-01T00:00:00Z',
                   like_count: 0, comment_count: '2', liked_by_me: false, author_in_my_clique: false, is_mine: false, media: null }
    const { api, calls } = fakeClient([
      { data: [{ ...post, shared_at: '2026-12-02T00:00:00Z' }] },
      { data: [{ ...post, reason: 'Because', tier: 1 }, { ...post, id: 'p2', tier: 2 }] },
      { data: 'follows_everyone' },
      { data: null },
    ])
    const shares = await api.memberShares('me', { createdAt: '2026-12-03T00:00:00Z', id: 'x' })
    expect(shares?.[0]).toMatchObject({ id: 'p1', commentCount: 2, activityAt: '2026-12-02T00:00:00Z' })
    expect(calls[0].args).toEqual({ p_member: 'me', p_before: '2026-12-03T00:00:00Z', p_limit: 20 })
    expect((await api.discoverFeed())?.map((p) => p.tier)).toEqual([1, 2])
    expect(await api.discoverEmptyReason()).toBe('follows_everyone')
    expect(await api.discoverEmptyReason()).toBeNull()
  })

  it('maps resurfaced posts with the first sharer and the count; null before the migration', async () => {
    const post = { id: 'p1', author_id: 'c1', author_username: 'c', author_display_name: 'C', body: 'B', created_at: '2026-12-01T00:00:00Z',
                   like_count: 1, comment_count: 0, liked_by_me: false, author_in_my_clique: false, is_mine: false, media: null }
    const { api, calls } = fakeClient([
      { data: [{ ...post, resurfaced_at: '2026-12-02T00:00:00Z', shared_by_id: 'f1', shared_by_username: 'f', shared_by_display_name: 'F', other_sharers: '2' }] },
      { error: missing('app_feed_resurfaced', 'p_limit') },
    ])
    expect((await api.feedResurfaced())?.[0]).toMatchObject({ id: 'p1', likeCount: 1, activityAt: '2026-12-02T00:00:00Z', resurfacedAt: '2026-12-02T00:00:00Z',
                                                              sharedBy: { id: 'f1', username: 'f', displayName: 'F' }, otherSharers: 2 })
    expect(calls[0]).toEqual({ fn: 'app_feed_resurfaced', args: { p_limit: 50 } })
    expect(await api.feedResurfaced()).toBeNull()
  })

  it('maps insights, with every figure null when suppressed', async () => {
    const { api } = fakeClient([
      { data: { suppressed: true, threshold: 5, unique_viewers: null, engaged_viewers: null, passive_viewers: null, engagement_rate: null,
                follower_viewers: null, non_follower_viewers: null, clique_viewers: null, general_viewers: null } },
      { data: { suppressed: false, threshold: 5, unique_viewers: 8, engaged_viewers: 5, passive_viewers: 3, engagement_rate: 0.625,
                follower_viewers: 3, non_follower_viewers: 5, clique_viewers: 1, general_viewers: 7, days: 30, posts: 2 } },
      { error: missing('app_post_insights', 'p_post') },
    ])
    expect(await api.postInsights('p1')).toMatchObject({ suppressed: true, uniqueViewers: null, engagementRate: null })
    expect(await api.myAudienceSummary()).toEqual({ suppressed: false, threshold: 5, uniqueViewers: 8, engagedViewers: 5, passiveViewers: 3, engagementRate: 0.625,
                                                    followerViewers: 3, nonFollowerViewers: 5, cliqueViewers: 1, generalViewers: 7, days: 30, posts: 2 })
    expect(await api.postInsights('p1')).toBeNull()
  })
})

describe('Home, one entry per original post (20261231700000)', () => {
  const MISSING_HOME = { code: 'PGRST202', message: 'Could not find the function public.app_home_feed_page(p_before_at, p_before_id, p_filter, p_limit) in the schema cache' }
  const MISSING_PAGE = { code: 'PGRST202', message: 'Could not find the function public.app_home_page(p_before_at, p_before_id, p_filter, p_limit) in the schema cache' }
  const row = (extra: Record<string, unknown> = {}) => ({
    id: 'p1', author_id: 'x', author_username: 'xavier', author_display_name: 'Xavier', body: 'Hello', created_at: '2026-12-01T09:00:00Z',
    like_count: '3', comment_count: 2, liked_by_me: false, author_in_my_clique: false, is_mine: false, media: null,
    activity_at: '2026-12-01T10:00:00Z', reposted_by_id: null, reposted_by_username: null, reposted_by_display_name: null, reposters: [], reposter_count: 0,
    ...extra,
  })

  it('reads app_home_feed_page with the filter and cursor, and keeps the creator, counts and reposters', async () => {
    const reposters = [{ id: 'a', username: 'ada', display_name: 'Ada' }, { id: 'b', username: 'bo', display_name: 'Bo' }]
    const { api, calls } = fakeClient([{ error: MISSING_PAGE }, { data: [row({ reposted_by_id: 'a', reposted_by_username: 'ada', reposted_by_display_name: 'Ada', reposters, reposter_count: 3 })] }])
    const [p] = (await api.homeFeed({ createdAt: '2026-12-02T00:00:00Z', id: 'z' }, 'following'))!
    const args = { p_filter: 'following', p_before_at: '2026-12-02T00:00:00Z', p_before_id: 'z', p_limit: 20 }
    expect(calls).toEqual([{ fn: 'app_home_page', args }, { fn: 'app_home_feed_page', args }])
    expect(p.author).toEqual({ id: 'x', username: 'xavier', displayName: 'Xavier' })
    expect([p.likeCount, p.commentCount, p.activityAt]).toEqual([3, 2, '2026-12-01T10:00:00Z'])
    expect(p.reposters).toEqual([{ id: 'a', username: 'ada', displayName: 'Ada' }, { id: 'b', username: 'bo', displayName: 'Bo' }])
    expect(p.reposterCount).toBe(3)
  })

  it('an original keeps no reposters; incomplete names are never shown and the count never falls below the names', async () => {
    const { api } = fakeClient([{ error: MISSING_PAGE }, { data: [row(), row({ id: 'p2', reposters: [{ id: 'a', username: null, display_name: 'Ada' }, { id: 'b', username: 'bo', display_name: 'Bo' }, { id: 'c', username: 'cy', display_name: 'Cy' }, { id: 'd', username: 'di', display_name: 'Di' }], reposter_count: 1 })] }])
    const [a, b] = (await api.homeFeed())!
    expect(a.reposters).toEqual([])
    expect(a.reposterCount).toBe(0)
    expect(b.reposters?.map((r) => r.id)).toEqual(['b', 'c'])
    expect(b.reposterCount).toBe(2)
  })

  it('is null before the migration, and any other error is thrown', async () => {
    expect(await fakeClient([{ error: MISSING_PAGE }, { error: MISSING_HOME }]).api.homeFeed()).toBeNull()
    await expect(fakeClient([{ error: MISSING_PAGE }, { error: { code: 'P0001', message: 'invalid_filter' } }]).api.homeFeed()).rejects.toBeInstanceOf(AppApiError)
  })

  it('SP-UX-002 v1.3: reads app_home_page where it exists, with the same arguments, and never falls back on its other errors', async () => {
    const { api, calls } = fakeClient([{ data: [row()] }])
    const [p] = (await api.homeFeed(undefined, 'all'))!
    expect(calls).toEqual([{ fn: 'app_home_page', args: { p_filter: 'all', p_before_at: null, p_before_id: null, p_limit: 20 } }])
    expect(p.id).toBe('p1')
    const failing = fakeClient([{ error: { code: 'P0001', message: 'invalid_filter' } }])
    await expect(failing.api.homeFeed()).rejects.toBeInstanceOf(AppApiError)
    expect(failing.calls.map((c) => c.fn)).toEqual(['app_home_page'])
  })

  it('the earlier feed functions get Following as their "all"', async () => {
    const { api, calls } = fakeClient([{ data: [] }])
    await api.feed(undefined, 'following')
    expect(calls[0]).toEqual({ fn: 'app_feed_items_page', args: { p_before_at: null, p_before_id: null, p_limit: 20, p_filter: 'all' } })
  })

  it('profile_reposts is read from app_features, off when absent', async () => {
    expect((await fakeClient([{ data: { profile_reposts: true } }]).api.features())?.profileReposts).toBe(true)
    expect((await fakeClient([{ data: {} }]).api.features())?.profileReposts).toBe(false)
  })

  it('legacy_content_retired is read from app_features (20270116000000), not retired when absent (member Production today)', async () => {
    expect((await fakeClient([{ data: { legacy_content_retired: true } }]).api.features())?.legacyContentRetired).toBe(true)
    expect((await fakeClient([{ data: { legacy_content_retired: false, clique_loyalty: false } }]).api.features())?.legacyContentRetired).toBe(false)
    expect((await fakeClient([{ data: { ads: true } }]).api.features())?.legacyContentRetired).toBe(false)
  })
})

describe('Followers / Following (UX-44, 20261231700000)', () => {
  it('reads app_member_follow_list with the kind, search and cursor, and maps the rows', async () => {
    const { api, calls } = fakeClient([{ data: [{ id: 'a', username: 'ada', display_name: 'Ada', followed_at: '2026-12-01T10:00:00Z', followed_by_me: true }] }])
    const rows = await api.followList('m1', 'following', '  Ada ', '2026-12-02T00:00:00Z')
    expect(calls).toEqual([{ fn: 'app_member_follow_list', args: { p_member: 'm1', p_kind: 'following', p_query: 'Ada', p_before: '2026-12-02T00:00:00Z', p_limit: 30 } }])
    expect(rows).toEqual([{ id: 'a', username: 'ada', displayName: 'Ada', followedAt: '2026-12-01T10:00:00Z', followedByMe: true }])
  })

  it('sends no search for a blank one; null before the migration; not_found is thrown', async () => {
    const { api, calls } = fakeClient([{ data: [] }])
    await api.followList('m1', 'followers', '   ')
    expect(calls[0].args.p_query).toBeNull()
    expect(await fakeClient([{ error: { code: 'PGRST202', message: 'Could not find the function public.app_member_follow_list(p_before, p_kind, p_limit, p_member, p_query) in the schema cache' } }]).api.followList('m1', 'followers')).toBeNull()
    await expect(fakeClient([{ error: { code: 'P0001', message: 'not_found' } }]).api.followList('m2', 'followers')).rejects.toBeInstanceOf(AppApiError)
  })

  it('follow_lists_public is read from app_features, off when absent', async () => {
    expect((await fakeClient([{ data: { follow_lists_public: true } }]).api.features())?.followListsPublic).toBe(true)
    expect((await fakeClient([{ data: {} }]).api.features())?.followListsPublic).toBe(false)
    // The key itself says the database has the lists (20261231700000); before it, no links to them.
    expect((await fakeClient([{ data: { follow_lists_public: false } }]).api.features())?.followLists).toBe(true)
    expect((await fakeClient([{ data: { ads: true } }]).api.features())?.followLists).toBe(false)
  })
})

// config/rpc-ahead-of-production.json: every function the app calls that member
// Production does not have yet (scripts/check-rpc-compat.mjs) degrades on the
// exact "function not found" answer. Those without their own test elsewhere are here.
describe('functions ahead of member Production degrade when missing', () => {
  it('v8 reactions (20270131200000): the rail and Top reactions read rows, [] when nothing qualifies, null when missing', async () => {
    const row = {
      reaction_id: 'r1', created_at: '2026-12-25T10:00:00Z', body: 'So good', reaction_media: { kind: 'video', source: 'post', width: 720, height: 1280, has_poster: true, duration_seconds: 14 },
      reactor_id: 'm1', reactor_username: 'ada', reactor_display_name: 'Ada',
      original_post_id: 'p1', original_creator_id: 'c1', original_creator_username: 'cy', original_creator_display_name: 'Cy',
      original_media: { kind: 'photo', width: 1080, height: 1350, description: null }, split_with_username: 'cy', like_count: '3', liked_by_me: true,
    }
    const { api, calls } = fakeClient([
      { data: [row, { reaction_id: null }] },
      { data: [] },
      { error: missing('app_reactions_feed', 'p_before_at, p_before_id, p_limit') },
      { error: missing('app_something_else') },
      { data: [{ ...row, reaction_id: 'r2', rank: 2, window_like_count: 4 }, { ...row, rank: 1, window_like_count: 5, reaction_media: { kind: 'video', source: 'sequence', has_poster: false, duration_seconds: null } }] },
      { data: [] },
      { error: missing('app_top_reactions', 'p_limit, p_window') },
      { error: { code: 'P0001', message: 'invalid_request' } },
    ])
    const items = await api.reactionsFeed!({ createdAt: '2026-12-25T11:00:00Z', id: 'r0' })
    expect(items).toEqual([{
      id: 'r1', createdAt: '2026-12-25T10:00:00Z', body: 'So good',
      media: { kind: 'video', source: 'post', width: 720, height: 1280, hasPoster: true, durationSeconds: 14 },
      reactor: { id: 'm1', username: 'ada', displayName: 'Ada' },
      original: { id: 'p1', creator: { id: 'c1', username: 'cy', displayName: 'Cy' }, media: { kind: 'photo', width: 1080, height: 1350, description: null } },
      splitWithUsername: 'cy', likeCount: 3, likedByMe: true,
    }])
    expect(calls[0]).toEqual({ fn: 'app_reactions_feed', args: { p_before_at: '2026-12-25T11:00:00Z', p_before_id: 'r0', p_limit: 20 } })
    // Nothing qualifies: an empty list (the screen's empty state), not null.
    expect(await api.reactionsFeed!()).toEqual([])
    expect(calls[1].args).toEqual({ p_before_at: null, p_before_id: null, p_limit: 20 })
    // member Production (no migration): null, so the rail is hidden.
    expect(await api.reactionsFeed!()).toBeNull()
    await expect(api.reactionsFeed!()).rejects.toBeInstanceOf(AppApiError)
    const top = await api.topReactions!('week')
    expect(calls[4]).toEqual({ fn: 'app_top_reactions', args: { p_window: 'week', p_limit: 20 } })
    expect(top?.map((t) => [t.id, t.rank, t.windowLikeCount])).toEqual([['r1', 1, 5], ['r2', 2, 4]])
    expect(top?.[0].media).toEqual({ kind: 'video', source: 'sequence', width: null, height: null, hasPoster: false, durationSeconds: null })
    expect(await api.topReactions!('today')).toEqual([])
    expect(await api.topReactions!('all')).toBeNull()
    await expect(api.topReactions!('all')).rejects.toMatchObject({ code: 'invalid_request' })
  })

  it('v8 small reads (20270131300000): Member since, Insights totals, Activity new posts and batched takes; null when missing', async () => {
    const take = { id: 't1', author_id: 'a1', author_username: 'ada', author_display_name: 'Ada', body: 'take', created_at: '2026-12-25T10:00:00Z', like_count: 2, comment_count: 0, liked_by_me: false, author_in_my_clique: true, is_mine: false, media: null }
    const { api, calls } = fakeClient([
      { data: '2026-10-01T00:00:00+00:00' },
      { data: null },
      { error: missing('app_member_since', 'p_member') },
      { error: { code: 'P0001', message: 'no_pilot_access' } },
      { data: { days: 7, totals: { likes: 2, comments: 1, saves: 1, reactions: 2, reposts: 1 }, previous: { likes: 1, comments: 1, saves: 0, reactions: 1, reposts: 1 }, daily_reactions: [{ day: '2026-12-19', count: 0 }, { day: '2026-12-25', count: '2' }, { count: 9 }], time_zone: 'America/Toronto' } },
      { data: { days: null, totals: { likes: 3, comments: 2, saves: 1, reactions: 3, reposts: 2 }, previous: null, daily_reactions: [] } },
      { data: null },
      { error: missing('app_insights_totals', 'p_days') },
      { data: { read_through: null, items: [{ key: 'k1', kind: 'post', at: '2026-12-25T10:00:00Z', actor: { id: 'a1', username: 'ada', display_name: 'Ada' }, post_id: 'p1', comment_id: null, excerpt: 'Hi', media: null, unread: true }, { key: 'k2', kind: 'like', at: 'x', actor: { id: 'a1', username: 'ada', display_name: 'Ada' }, post_id: 'p2' }] } },
      { data: null },
      { error: missing('app_activity_new_posts', 'p_before, p_limit') },
      { data: [{ ...take, post_id: 'p1' }, { ...take, id: 't2', post_id: 'p1' }, { ...take, id: 't3', post_id: 'p2' }] },
      { error: missing('app_posts_takes', 'p_per_post, p_posts') },
    ])
    expect(await api.memberSince!('m1')).toBe('2026-10-01T00:00:00+00:00')
    expect(calls[0]).toEqual({ fn: 'app_member_since', args: { p_member: 'm1' } })
    expect(await api.memberSince!('m2')).toBeNull()
    expect(await api.memberSince!('m3')).toBeNull()
    await expect(api.memberSince!('m4')).rejects.toBeInstanceOf(AppApiError)
    expect(await api.insightsTotals!(7)).toEqual({
      days: 7, totals: { likes: 2, comments: 1, saves: 1, reactions: 2, reposts: 1 }, previous: { likes: 1, comments: 1, saves: 0, reactions: 1, reposts: 1 },
      dailyReactions: [{ day: '2026-12-19', count: 0 }, { day: '2026-12-25', count: 2 }],
    })
    expect(calls[4]).toEqual({ fn: 'app_insights_totals', args: { p_days: 7 } })
    expect(await api.insightsTotals!(null)).toMatchObject({ days: null, previous: null, dailyReactions: [] })
    expect(calls[5].args).toEqual({ p_days: null })
    // design_v3 off: null, as when missing.
    expect(await api.insightsTotals!(28)).toBeNull()
    expect(await api.insightsTotals!(30)).toBeNull()
    const page = await api.activityNewPosts!()
    expect(calls[8]).toEqual({ fn: 'app_activity_new_posts', args: { p_before: null, p_limit: 30 } })
    expect(page).toEqual({ readThrough: null, items: [{ key: 'k1', kind: 'post', at: '2026-12-25T10:00:00Z', actor: { id: 'a1', username: 'ada', displayName: 'Ada' }, postId: 'p1', commentId: null, excerpt: 'Hi', unread: true, media: null }] })
    expect(await api.activityNewPosts!('2026-12-25T10:00:00Z', 10)).toBeNull()
    expect(await api.activityNewPosts!()).toBeNull()
    expect(await api.postsTakes!([])).toEqual({})
    const batch = await api.postsTakes!(['p1', 'p2', 'p1'], 2)
    expect(calls[11]).toEqual({ fn: 'app_posts_takes', args: { p_posts: ['p1', 'p2'], p_per_post: 2 } })
    expect(Object.keys(batch!)).toEqual(['p1', 'p2'])
    expect(batch!.p1.map((p) => p.id)).toEqual(['t1', 't2'])
    expect(await api.postsTakes!(['p1'])).toBeNull()
  })

  it('v8.1 post extras (20270131600000): skins and stories by post, in chunks of 100; null when missing; the author saves', async () => {
    const p1 = '11111111-1111-4111-8111-111111111111'
    const p2 = '22222222-2222-4222-8222-222222222222'
    const many = Array.from({ length: 101 }, (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`)
    const { api, calls } = fakeClient([
      { data: {} },
      { data: { [p1]: { skin: 'coral', story: 'A long story' }, [p2]: { skin: 'Not A Skin!', story: '   ' }, 'not-a-uuid': { skin: 'coral', story: 'x' } } },
      { data: {} },
      { data: { [many[100]]: { skin: null, story: 'Last' } } },
      { error: missing('app_post_extras', 'p_posts') },
      { error: { code: 'P0001', message: 'no_pilot_access' } },
      { data: null },
    ])
    // The probe: one call with no post.
    expect(await api.postExtras!([])).toEqual({})
    expect(calls[0]).toEqual({ fn: 'app_post_extras', args: { p_posts: [] } })
    // Unknown skins read as Auto, blank stories as none, entries with neither and bad ids are left out.
    expect(await api.postExtras!([p1, p2, p1, 'nope'])).toEqual({ [p1]: { skin: 'coral', story: 'A long story' } })
    expect(calls[1].args).toEqual({ p_posts: [p1, p2] })
    expect(await api.postExtras!(many)).toEqual({ [many[100]]: { skin: null, story: 'Last' } })
    expect((calls[2].args as { p_posts: string[] }).p_posts).toHaveLength(100)
    expect(calls[3].args).toEqual({ p_posts: [many[100]] })
    // Before the migration: null (every post is Auto, nothing offered).
    expect(await api.postExtras!([p1])).toBeNull()
    await expect(api.postExtras!([p1])).rejects.toBeInstanceOf(AppApiError)
    await api.setPostExtras!(p1, 'seafoam', 'Story')
    expect(calls[6]).toEqual({ fn: 'app_set_post_extras', args: { p_post: p1, p_skin: 'seafoam', p_story: 'Story' } })
  })

  it('referral visibility (20270123000000): reads names and places, and is null when the function is missing', async () => {
    const { api, calls } = fakeClient([
      { data: { has_link: true, state: 'open', places_left_today: 3, per_link_daily: 25, shared_limit: true, joined: ['Ada', 'Ben', ''], joined_count: 2 } },
      { data: { has_link: false, state: 'no_link', places_left_today: null, per_link_daily: 25, shared_limit: false, joined: [], joined_count: 0 } },
      { data: { state: 'something new' } },
      { error: missing('app_my_referral_visibility') },
      { error: missing('app_something_else') },
    ])
    expect(await api.myReferralVisibility!()).toEqual({ hasLink: true, state: 'open', placesLeftToday: 3, perLinkDaily: 25, sharedLimit: true, joined: ['Ada', 'Ben'], joinedCount: 2 })
    expect(await api.myReferralVisibility!()).toEqual({ hasLink: false, state: 'no_link', placesLeftToday: null, perLinkDaily: 25, sharedLimit: false, joined: [], joinedCount: 0 })
    // An answer the app doesn't know reads as not offered.
    expect(await api.myReferralVisibility!()).toBeNull()
    expect(await api.myReferralVisibility!()).toBeNull()
    await expect(api.myReferralVisibility!()).rejects.toBeInstanceOf(AppApiError)
    expect(calls[0].fn).toBe('app_my_referral_visibility')
  })

  it('the registration journey (20270119000000): finishing joining reads as not offered', async () => {
    const { api } = fakeClient([{ error: missing('app_joining_status') }, { error: missing('app_something_else') }])
    expect(await api.joiningStatus()).toBeNull()
    await expect(api.joiningStatus()).rejects.toBeInstanceOf(AppApiError)
  })

  it('Discover settings, the ads lifecycle, the waitlist and the official account read as absent', async () => {
    const { api } = fakeClient([
      { error: missing('app_discover_settings') },
      { error: missing('app_founder_ads_lifecycle') },
      { error: missing('app_founder_waitlist_overview') },
      { error: missing('app_official_account') },
      { error: missing('app_official_feed') },
      { error: missing('app_founder_official_status') },
      // Another function missing is not this one.
      { error: missing('app_something_else') },
    ])
    expect(await api.discoverSettings()).toBeNull()
    expect(await api.founderAdsLifecycle()).toBeNull()
    expect(await api.founderWaitlist()).toBeNull()
    expect(await api.officialAccount()).toBeNull()
    expect(await api.officialFeed()).toEqual([])
    expect(await api.founderOfficial()).toBeNull()
    await expect(api.discoverSettings()).rejects.toBeInstanceOf(AppApiError)
  })

  it('Quick Feedback and recognition (20270126000000, 20270126400000): absent or switched off reads as not offered', async () => {
    const off = { code: 'P0001', message: 'not_available' }
    const { api, calls } = fakeClient([
      { error: missing('app_my_feedback', 'p_limit') },
      { error: off },
      { data: [{ id: 'f1', type: 'bug', feature: 'other', body: 'It broke', status: 'linked', created_at: 'c', updated_at: 'u' }] },
      { error: missing('app_something_else') },
      { error: missing('app_my_feedback_recognition') },
      { error: off },
      { data: { points: 50, awards: 1 } },
      { error: missing('app_founder_feedback_link', 'p_duplicate_of, p_id') },
      { error: missing('app_founder_feedback_recognise', 'p_id, p_reason') },
      { error: missing('app_founder_feedback_recognition_reverse', 'p_id, p_reason') },
      { error: { code: 'P0001', message: 'monthly_limit' } },
    ])
    expect(await api.myFeedback!()).toBeNull()
    expect(calls[0]).toEqual({ fn: 'app_my_feedback', args: { p_limit: 100 } })
    expect(await api.myFeedback!()).toBeNull()
    expect(await api.myFeedback!()).toEqual([{ id: 'f1', type: 'bug', feature: 'other', body: 'It broke', status: 'linked', createdAt: 'c', updatedAt: 'u' }])
    await expect(api.myFeedback!()).rejects.toBeInstanceOf(AppApiError)
    expect(await api.myFeedbackRecognition!()).toBeNull()
    expect(await api.myFeedbackRecognition!()).toBeNull()
    expect(await api.myFeedbackRecognition!()).toEqual({ points: 50, awards: 1 })
    await expect(api.founderLinkFeedback!('a', 'b')).rejects.toMatchObject({ code: 'not_available' })
    await expect(api.founderRecogniseFeedback!('a', 'why')).rejects.toMatchObject({ code: 'not_available' })
    await expect(api.founderReverseFeedbackRecognition!('a', 'why')).rejects.toMatchObject({ code: 'not_available' })
    await expect(api.founderRecogniseFeedback!('a', 'why')).rejects.toMatchObject({ code: 'monthly_limit' })
    expect(calls.slice(7).map((c) => c.fn)).toEqual([
      'app_founder_feedback_link',
      'app_founder_feedback_recognise',
      'app_founder_feedback_recognition_reverse',
      'app_founder_feedback_recognise',
    ])
  })

  it('sample creators (20270121000000): null without the function, the rows mapped with it, other errors thrown', async () => {
    const { api, calls } = fakeClient([
      { error: missing('app_sample_creators') },
      { data: [{ user_id: 's-1', topic: 'int.food' }, { user_id: 's-2', topic: null }, { user_id: null, topic: 'int.art' }] },
      { error: missing('app_something_else') },
    ])
    expect(await api.sampleCreators()).toBeNull()
    expect(calls[0]).toEqual({ fn: 'app_sample_creators', args: undefined })
    expect(await api.sampleCreators()).toEqual([
      { id: 's-1', topic: 'int.food' },
      { id: 's-2', topic: '' },
    ])
    await expect(api.sampleCreators()).rejects.toBeInstanceOf(AppApiError)
  })

  it('Discover D7 reads (20270118100000) fall back to the legacy topics, the legacy topic posts and app_discover_people', async () => {
    const { api, calls } = fakeClient([
      { error: missing('app_discover_topics') },
      { data: [{ slug: 'food', label: 'Food' }] },
      { error: missing('app_discover_topic_posts', 'p_limit, p_topic') },
      { data: [] },
      { error: missing('app_discover_topic_posts', 'p_limit, p_topic') },
      { error: missing('app_discover_people_cards', 'p_limit, p_query, p_topic') },
      {
        data: [
          { id: 'm1', username: 'ann', display_name: 'Ann', post_count: 3, follower_count: 9, followed_by_me: false, in_my_clique: false, bio: 'Bio', follow_reason: 'Recipes weekly', topics: ['food'], shared_topics: 1 },
          { id: 'm2', username: 'bo', display_name: 'Bo', post_count: 0, follower_count: 0, followed_by_me: true, in_my_clique: false, bio: '  ', follow_reason: null, topics: [], shared_topics: 0 },
        ],
      },
    ])
    expect(await api.discoverTopics!()).toEqual([{ id: 'food', label: 'Food', legacySlug: 'food', source: 'legacy' }])
    expect(await api.discoverTopicPosts!({ id: 'food', label: 'Food', legacySlug: 'food', source: 'legacy' })).toEqual([])
    expect(calls[3]).toEqual({ fn: 'app_discover_content', args: { p_topic: 'food', p_limit: 30 } })
    // A subject without a legacy topic has nothing to fall back to.
    expect(await api.discoverTopicPosts!({ id: 'int.career', label: 'Career', legacySlug: null, source: 'taxonomy' })).toBeNull()
    const cards = await api.discoverPeopleCards!('', undefined)
    expect(calls.at(-1)?.fn).toBe('app_discover_people')
    expect(cards).toEqual([
      { id: 'm1', username: 'ann', displayName: 'Ann', statement: 'Recipes weekly', statementSource: 'follow_reason', postingTopics: [], reason: 'shares_interests', followedByMe: false, inMyClique: false },
      { id: 'm2', username: 'bo', displayName: 'Bo', statement: null, statementSource: null, postingTopics: [], reason: 'new_to_explore', followedByMe: true, inMyClique: false },
    ])
    // Personal interests are never shown as posting topics, and no follower count is carried.
    expect(JSON.stringify(cards)).not.toMatch(/follower|food/)
  })

  it('Discover D7 reads map the server rows defensively', async () => {
    const { api, calls } = fakeClient([
      { data: [{ id: 'int.career', label: 'Career', legacy_slug: null, sort: 1, source: 'taxonomy' }] },
      { data: [] },
      {
        data: [
          {
            id: 'm1', username: 'ann', display_name: 'Ann', statement: 'Bio text', statement_source: 'bio',
            posting_topics: [{ id: 'int.food', label: 'Food', legacy_slug: 'food' }, { id: 3 }], reason: 'matches_interests', followed_by_me: false, in_my_clique: false,
          },
          { id: 'm2', username: 'bo', display_name: 'Bo', statement: null, statement_source: null, posting_topics: null, reason: 'popular', followed_by_me: false, in_my_clique: false },
        ],
      },
    ])
    expect(await api.discoverTopics!()).toEqual([{ id: 'int.career', label: 'Career', legacySlug: null, source: 'taxonomy' }])
    await api.discoverTopicPosts!({ id: 'int.career', label: 'Career', legacySlug: null, source: 'taxonomy' })
    expect(calls[1]).toEqual({ fn: 'app_discover_topic_posts', args: { p_topic: 'int.career', p_limit: 30 } })
    const cards = await api.discoverPeopleCards!(' ann ', 'food')
    expect(calls[2]).toEqual({ fn: 'app_discover_people_cards', args: { p_query: 'ann', p_topic: 'food', p_limit: 30 } })
    expect(cards[0]).toMatchObject({ statement: 'Bio text', statementSource: 'bio', postingTopics: [{ id: 'int.food', label: 'Food', legacySlug: 'food' }], reason: 'matches_interests' })
    expect(cards[1]).toMatchObject({ postingTopics: [], reason: 'new_to_explore' })
  })

  it('creator post labels (20270117000000) read as absent, and setting them says not available', async () => {
    const { api } = fakeClient([
      { error: missing('app_post_label_options') },
      { error: missing('app_post_creator_labels', 'p_post') },
      { error: missing('app_set_post_labels', 'p_post, p_purpose, p_subject, p_topics') },
    ])
    expect(await api.postLabelOptions()).toBeNull()
    expect(await api.postCreatorLabels('p1')).toBeNull()
    await expect(api.setPostLabels('p1', { subject: 'int.career', topics: [], purpose: null })).rejects.toMatchObject({ code: 'not_available' })
  })

  it('creator post labels: options switched off read as null; answers are read defensively and the refusals are known', async () => {
    const { api, calls } = fakeClient([
      { data: { available: false, release: null, subjects: [], topics: [], purposes: [], suggested: { subjects: [], topics: [], purposes: [] } } },
      {
        data: {
          available: true,
          release: 'tx-0.2',
          subjects: [{ id: 'int.career', label: 'Career', legacy_slug: null, sensitivity: 'standard' }, { id: 7 }],
          topics: [{ id: 'top.interviews', label: 'Interviews', subject: 'int.career', sensitivity: 'standard' }],
          purposes: [{ id: 'pur.teach', label: 'Teaches something', description: 'How to' }],
          suggested: { subjects: ['int.career'], topics: [], purposes: ['pur.teach', 3] },
        },
      },
      { data: { subject: 'int.career', topics: ['top.interviews', 'top.a', 'top.b'], purpose: null } },
      { error: { code: 'P0001', message: 'subject_mismatch', details: '', hint: '' } },
    ])
    expect(await api.postLabelOptions()).toBeNull()
    expect(await api.postLabelOptions()).toEqual({
      subjects: [{ id: 'int.career', label: 'Career', legacySlug: null, sensitivity: 'standard' }],
      topics: [{ id: 'top.interviews', label: 'Interviews', subject: 'int.career', sensitivity: 'standard' }],
      purposes: [{ id: 'pur.teach', label: 'Teaches something', description: 'How to' }],
      suggested: { subjects: ['int.career'], topics: [], purposes: ['pur.teach'] },
    })
    expect(await api.setPostLabels('p1', { subject: 'int.career', topics: ['top.interviews', 'top.a', 'top.b'], purpose: null })).toEqual({
      subject: 'int.career',
      topics: ['top.interviews', 'top.a'],
      purpose: null,
    })
    expect(calls[2]).toEqual({ fn: 'app_set_post_labels', args: { p_post: 'p1', p_subject: 'int.career', p_topics: ['top.interviews', 'top.a'], p_purpose: null } })
    await expect(api.setPostLabels('p1', { subject: 'int.career', topics: [], purpose: null })).rejects.toMatchObject({ code: 'subject_mismatch' })
  })

  it('a campaign status change with a reason falls back to the two-argument function before 20261231920000', async () => {
    const { api, calls } = fakeClient([
      { error: missing('app_founder_set_campaign_status', 'p_campaign, p_reason, p_status') },
      { data: null },
    ])
    await api.founderSetCampaignStatus('c1', 'paused', '  Paused for review ')
    expect(calls).toEqual([
      { fn: 'app_founder_set_campaign_status', args: { p_campaign: 'c1', p_status: 'paused', p_reason: 'Paused for review' } },
      { fn: 'app_founder_set_campaign_status', args: { p_campaign: 'c1', p_status: 'paused' } },
    ])
    // Any other refusal is not swallowed.
    const other = fakeClient([{ error: { code: 'P0001', message: 'not_allowed', details: '', hint: '' } }])
    await expect(other.api.founderSetCampaignStatus('c1', 'paused', 'why')).rejects.toBeInstanceOf(AppApiError)
  })
})
