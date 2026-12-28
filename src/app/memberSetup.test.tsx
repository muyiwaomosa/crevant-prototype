// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import { AuthProvider } from '../auth/AuthProvider'
import MemberRoutes from './MemberRoutes'
import type { AppApi, Features, Post, ProfileDetails } from './api'
import type { MyFocus } from './api/focus'
import type { CreatorProfile } from './api/creatorProfile'
import { DESCRIPTION_MAX } from './api/creatorProfile'
import { createMemberPreferencesApi, type MemberPreferencesApi } from './api/memberPreferences'
import type { ObservedSummaryConsent } from './api/preferences'
import type { TaxonomyNode } from './api/taxonomy'
import { focusToSave, mattersGroups, postKinds, preferencesFlow, purposesOf, relevantGroupsFirst, topicLimit, topicLimitProblem } from './preferencesModel'
import { TUNE_AFTER_VISITS } from './progressive'

// The browser's photo preparation (canvas) doesn't exist in jsdom: stand in for it (visual first: a post has a photo).
vi.mock('./photoPrep', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./photoPrep')>()),
  preparePhoto: vi.fn(async () => ({ blob: new Blob(['jpeg'], { type: 'image/jpeg' }), preview: 'blob:preview', width: 1600, height: 1067 })),
}))

/**
 * SP-MVP-EXT-001, 08-UX-PREVIEWS revision 3: Make Splitpost yours, What you
 * share and the interest limit, and (SP-ACT-001 R1.10) first run and the
 * questions asked in context, against the real members area with an in-memory
 * data layer. With the switches off (or the functions absent, as on member
 * Production) none of the 08 questions is asked anywhere.
 */

const ME = { id: '00000000-0000-4000-8000-000000000001', username: 'ada', displayName: 'Ada Okafor' }
const ago = (h: number) => new Date(Date.now() - h * 3600_000).toISOString()

const node = (id: string, kind: TaxonomyNode['kind'], label: string, o: Partial<TaxonomyNode> = {}): TaxonomyNode => ({
  id,
  kind,
  parent: null,
  label,
  memberLabel: null,
  description: null,
  synonyms: [],
  sensitivity: 'standard',
  legacySlug: null,
  sortOrder: null,
  ...o,
})
const NODES: TaxonomyNode[] = [
  node('dim.relationships', 'dimension', 'Relationships', { sensitivity: 'high', sortOrder: 10 }),
  node('dim.finances', 'dimension', 'Money', { sensitivity: 'high', sortOrder: 20 }),
  node('dim.career', 'dimension', 'Career & work', { sensitivity: 'elevated', sortOrder: 30 }),
  node('dim.lifestyle', 'dimension', 'Lifestyle & fun', { sortOrder: 70 }),
  node('dom.relationships.parenting', 'domain', 'Parenting', { parent: 'dim.relationships', memberLabel: 'Raising children', sensitivity: 'elevated', sortOrder: 1 }),
  node('dom.relationships.other', 'domain', 'Other', { parent: 'dim.relationships', memberLabel: 'Something else, or not sure yet', sortOrder: 9 }),
  node('dom.finances.debt_budgeting', 'domain', 'Debt & budgeting', { parent: 'dim.finances', memberLabel: 'Budgeting and paying off debt', sensitivity: 'high', sortOrder: 1 }),
  node('dom.finances.saving_wealth', 'domain', 'Saving', { parent: 'dim.finances', memberLabel: 'Saving and building wealth', sensitivity: 'elevated', sortOrder: 2 }),
  node('dom.career.business', 'domain', 'Business', { parent: 'dim.career', memberLabel: 'Starting or running a business', sortOrder: 1 }),
  node('dom.career.advancement', 'domain', 'Advancement', { parent: 'dim.career', memberLabel: 'Growing in your career', sensitivity: 'elevated', sortOrder: 2 }),
  node('dom.lifestyle.travel', 'domain', 'Travel', { parent: 'dim.lifestyle', memberLabel: 'Travel and adventure' }),
  node('int.food', 'interest', 'Food & cooking', { legacySlug: 'food', sortOrder: 10 }),
  node('int.money', 'interest', 'Money & business', { legacySlug: 'money', sortOrder: 20 }),
  node('int.family', 'interest', 'Family & parenting', { legacySlug: 'family', sensitivity: 'elevated', sortOrder: 30 }),
  node('top.weeknight', 'topic', 'Weeknight meals', { parent: 'int.food' }),
  node('pur.educate', 'purpose', 'Educate'),
  node('pur.equip', 'purpose', 'Equip'),
  node('pur.inspire', 'purpose', 'Inspire'),
  node('pur.express', 'purpose', 'Express'),
  node('pur.entertain', 'purpose', 'Entertain'),
  node('pur.connect', 'purpose', 'Connect'),
  node('pur.ask', 'purpose', 'Ask'),
  node('bkg.everyday_life', 'background_type', 'Everyday life'),
  node('bkg.faith_values', 'background_type', 'Faith and personal values', { sensitivity: 'high' }),
  node('out.calm', 'outcome', 'Calm', { memberLabel: 'Feeling calmer' }),
]
const TOPICS = ['food', 'money', 'tech', 'music', 'film', 'comedy', 'gaming', 'travel'].map((slug) => ({ slug, label: slug[0].toUpperCase() + slug.slice(1) }))

const ALL_ON: Partial<Features> = { focusAreas: true, memberPreferences: true, creatorProfiles: true, observedSummaryConsent: true }

type Call = [string, ...unknown[]]

/** An in-memory MemberPreferencesApi. Any other method read (such as the superseded setFocusIntents) fails the test. */
function fakePrefs(calls: Call[], start: { focus?: Partial<MyFocus>; consent?: Partial<ObservedSummaryConsent>; profile?: Partial<CreatorProfile> } = {}) {
  let focus: MyFocus = { available: true, intents: [], selections: [], consents: [], personalisationPaused: false, introduction: [], ...start.focus }
  let profile: CreatorProfile = { available: true, purposes: [], subjects: [], outcomes: [], background: [], description: null, visibility: { purposes: false, subjects: false, outcomes: false, description: false }, ...start.profile }
  let consent: ObservedSummaryConsent = { available: true, recommendationSignal: false, publicDisplay: false, history: [], ...start.consent }
  const label = (id: string) => NODES.find((n) => n.id === id)?.memberLabel ?? NODES.find((n) => n.id === id)?.label ?? id
  const impl: MemberPreferencesApi = {
    taxonomy: async () => ({ available: true, release: 'tx-test', nodes: NODES, mappings: [] }),
    myFocus: async () => focus,
    setFocusAreas: async (choices) => {
      calls.push(['setFocusAreas', choices])
      focus = {
        ...focus,
        selections: choices.map((c) => ({ id: c.id, kind: 'domain', dimension: NODES.find((n) => n.id === c.id)?.parent ?? 'dim.x', priority: !!c.priority, label: label(c.id), status: 'active', mergedInto: null, updatedAt: null })),
      }
      return focus
    },
    grantFocusConsent: async (d, t) => {
      calls.push(['grantFocusConsent', d, t])
      focus = { ...focus, consents: [...focus.consents, { dimension: d, consentTextId: t, grantedAt: ago(0), endedAt: null, endedReason: null }] }
      return focus
    },
    withdrawFocusConsent: async (d) => {
      calls.push(['withdrawFocusConsent', d])
      focus = { ...focus, consents: focus.consents.map((c) => (c.dimension === d ? { ...c, endedAt: ago(0) } : c)), selections: focus.selections.filter((s) => s.dimension !== d) }
      return focus
    },
    clearMyFocus: async () => {
      calls.push(['clearMyFocus'])
      focus = { ...focus, selections: [], consents: [], introduction: [] }
      return focus
    },
    setFocusPaused: async (p) => {
      calls.push(['setFocusPaused', p])
      focus = { ...focus, personalisationPaused: p }
      return focus
    },
    setIntroduction: async (choices) => {
      calls.push(['setIntroduction', choices])
      focus = { ...focus, introduction: choices }
      return focus
    },
    myCreatorProfile: async () => profile,
    // The public read (app_creator_profile): shown subjects and purposes only; outcomes, background and its description stay private (20270108000000).
    creatorProfile: async () => ({ ...profile, subjects: profile.visibility?.subjects ? profile.subjects : [], purposes: profile.visibility?.purposes ? profile.purposes : [], outcomes: [], background: [], description: null, visibility: null }),
    saveCreatorProfile: async (changes) => {
      calls.push(['saveCreatorProfile', changes])
      profile = {
        ...profile,
        ...(changes.subjects ? { subjects: changes.subjects.map((id) => ({ id, kind: NODES.find((n) => n.id === id)?.kind === 'topic' ? ('topic' as const) : ('interest' as const), label: label(id) })) } : {}),
        ...(changes.purposes ? { purposes: changes.purposes.map((id) => ({ id, label: label(id) })) } : {}),
        ...(changes.outcomes ? { outcomes: changes.outcomes.map((id) => ({ id, label: label(id) })) } : {}),
        ...(changes.background ? { background: changes.background.map((b) => ({ type: b.type, typeLabel: label(b.type), subject: b.subject ?? null, subjectLabel: null, selfDeclared: true as const })) } : {}),
        ...(changes.description !== undefined ? { description: changes.description } : {}),
        ...(changes.visibility ? { visibility: { ...profile.visibility!, ...changes.visibility } } : {}),
      }
      return profile
    },
    clearCreatorProfile: async () => {
      calls.push(['clearCreatorProfile'])
      profile = { ...profile, purposes: [], subjects: [], outcomes: [], background: [], description: null }
      return profile
    },
    observedConsent: async () => consent,
    optInObserved: async (scope, t) => {
      calls.push(['optInObserved', scope, t])
      consent = {
        ...consent,
        ...(scope === 'recommendation_signal' ? { recommendationSignal: true } : { publicDisplay: true }),
        history: [...consent.history, { scope, action: 'opt_in', consentTextId: t, source: 'member', recordedAt: ago(0) }],
      }
      return consent
    },
    withdrawObserved: async (scope) => {
      calls.push(['withdrawObserved', scope])
      consent = { ...consent, ...(scope === 'recommendation_signal' ? { recommendationSignal: false } : { publicDisplay: false }) }
      return consent
    },
    observedSummary: async () => ({ available: true, topics: [{ id: 'top.weeknight', label: 'Weeknight meals' }], purposes: [{ id: 'pur.educate', label: 'Educate' }] }),
  }
  return new Proxy(impl, {
    get(t, k: string) {
      if (k in t) return t[k as keyof MemberPreferencesApi]
      if (k === 'then') return undefined
      throw new Error(`unexpected preferences call: ${k}`)
    },
  })
}

function makeApi(opts: {
  features?: Partial<Features>
  onboarded?: boolean
  topics?: string[]
  prefs?: MemberPreferencesApi | null
  calls?: Call[]
  postCount?: number
  /** false: a brand-new account with no name yet (the name step comes first). */
  named?: boolean
  /** A picture already on the server. */
  picture?: string | null
  extra?: Partial<AppApi>
}) {
  const calls: Call[] = opts.calls ?? []
  let details = { identity: 'both' as const, bio: 'Home cook', followReason: null, topics: opts.topics ?? [], onboarded: opts.onboarded ?? true }
  let own: { id: string; username: string | null; displayName: string | null } = opts.named === false ? { id: ME.id, username: null, displayName: null } : ME
  let picture: string | null = opts.picture ?? null
  const known: Partial<AppApi> = {
    accessState: async () => ({ status: 'active', expiresAt: null }),
    ownProfile: async () => ({ ...own, createdAt: ago(48) }) as never,
    saveProfile: async (input: { username: string; displayName: string }) => {
      calls.push(['saveProfile', input])
      own = { id: ME.id, ...input }
    },
    me: async () => ({ id: ME.id, username: ME.username, displayName: ME.displayName, complete: true, followingCount: 2, followerCount: 4, cliqueCount: 0, postCount: opts.postCount ?? 1 }),
    member: async (u: string) =>
      (u === ME.username
        ? { id: ME.id, username: ME.username, displayName: ME.displayName, isMe: true, postCount: opts.postCount ?? 1, followerCount: 4, followingCount: 2, followedByMe: false, inMyClique: false, followsMe: false, cliqueCount: 0 }
        : null) as never,
    memberPosts: async () => [],
    memberDetails: async () => details as never,
    myMilestones: async () => ({ welcomeCompletedAt: ago(40), tourCompletedAt: ago(40), tourDismissedAt: null }) as never,
    myDetails: async () => details as never,
    saveDetails: async (d: ProfileDetails) => {
      calls.push(['saveDetails', d])
      details = { ...details, ...d, onboarded: true } as typeof details
    },
    myWebsite: async () => null,
    feedbackAccess: async () => ({ available: true, founder: false }),
    moderationAccess: async () => ({ available: true, moderator: false }),
    features: async () => ({ ads: false, sharing: true, videoPosts: false, videoPlayback: false, photos: true, rewards: true, ...opts.features }) as Features,
    topics: async () => TOPICS,
    suggested: async () => [],
    myNotices: async () => [],
    relationships: async () => [],
    following: async () => [],
    postMeta: async () => ({}),
    photoLinks: async () => ({}),
    avatarLinks: async (ids: string[]) => (picture && ids.includes(ME.id) ? { [ME.id]: { url: picture, updatedAt: ago(0) } } : {}),
    uploadAvatar: async () => {
      calls.push(['uploadAvatar'])
      picture = 'https://pics.test/ada-new.jpg'
    },
    discoverSettings: async () => null,
    ...opts.extra,
  }
  if (opts.prefs !== null) (known as { memberPreferences?: MemberPreferencesApi }).memberPreferences = opts.prefs ?? fakePrefs(calls)
  const api = new Proxy(known, { get: (t, k: string) => (k in t ? t[k as keyof AppApi] : async () => null) }) as AppApi
  return { api, calls }
}

const SESSION = { access_token: 't', refresh_token: 'r', user: { id: ME.id, email: 'ada@example.test' } }
const auth = {
  auth: {
    getSession: async () => ({ data: { session: SESSION }, error: null }),
    onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
  },
} as unknown as SupabaseClient

function renderAt(path: string, api: AppApi) {
  for (const k of [`splitpost.tour.${ME.id}`, `splitpost.welcome.${ME.id}`]) window.localStorage.setItem(k, 'seen')
  // The four welcome screens are tested on their own (welcomeScreens.test.tsx and below).
  if (window.localStorage.getItem(`splitpost.welcome-screens.${ME.id}`) === null) window.localStorage.setItem(`splitpost.welcome-screens.${ME.id}`, 'done')
  window.localStorage.setItem(`splitpost.first-steps.${ME.id}`, 'hidden')
  return render(
    <AuthProvider client={auth}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/app/*" element={<MemberRoutes api={api} />} />
        </Routes>
      </MemoryRouter>
    </AuthProvider>,
  )
}

const settle = () => act(() => new Promise((r) => setTimeout(r, 30)))
const names = (calls: Call[]) => calls.map((c) => c[0])
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }))

afterEach(() => {
  cleanup()
  window.localStorage.clear()
})

describe('preferences model (08 revision 3)', () => {
  it('needs focus_areas and member_preferences for the new flow; creator steps need creator_profiles', () => {
    expect(preferencesFlow(null)).toBeNull()
    expect(preferencesFlow({ ads: true, sharing: true, videoPosts: false, videoPlayback: true, photos: false, rewards: true })).toBeNull()
    expect(preferencesFlow({ ...({} as Features), focusAreas: true })).toBeNull()
    expect(preferencesFlow({ ...({} as Features), memberPreferences: true })).toBeNull()
    expect(preferencesFlow({ ...({} as Features), focusAreas: true, memberPreferences: true })).toEqual({ creator: false, observedSummary: false, loyalty: false })
    expect(preferencesFlow({ ...({} as Features), ...ALL_ON })).toEqual({ creator: true, observedSummary: true, loyalty: false })
  })

  it('groups What matters: everyday interests first, then life areas with their domains, "Something else" left out, consent wording per sensitive area', () => {
    const g = mattersGroups(NODES, TOPICS)
    expect(g.map((x) => x.heading)).toEqual(['Everyday life and fun', 'Relationships and family', 'Money', 'Work and business'])
    expect(g[1].choices.map((c) => c.label)).toEqual(['Raising children'])
    expect(g[1].consent).toEqual({ words: 'relationship and family', textId: 'focus-consent-relationships-v1' })
    expect(g[2].consent?.textId).toBe('focus-consent-finances-v1')
    expect(g[3].consent).toBeNull()
    // A sensitive area without approved wording is not offered.
    expect(mattersGroups([node('dim.x', 'dimension', 'X', { sensitivity: 'high' }), node('dom.x.a', 'domain', 'A', { parent: 'dim.x' })], null)).toEqual([])
  })

  it('saves choices in a sensitive area only with consent, and at most three priorities', () => {
    const g = mattersGroups(NODES, TOPICS)
    const chosen = ['dom.finances.saving_wealth', 'dom.career.business', 'dom.career.advancement', 'dom.relationships.parenting']
    expect(focusToSave(g, chosen, [], [])).toEqual([
      { id: 'dom.career.business', priority: false },
      { id: 'dom.career.advancement', priority: false },
    ])
    expect(focusToSave(g, chosen, ['dim.finances', 'dim.relationships'], chosen).filter((c) => c.priority)).toHaveLength(3)
  })

  it('the interest limit: 5 while member_preferences is off, 200 while on; off after on refuses only newly added interests', () => {
    expect(topicLimit(null)).toBe(5)
    expect(topicLimit({ memberPreferences: true } as Features)).toBe(200)
    const stored = ['a', 'b', 'c', 'd', 'e', 'f', 'g']
    expect(topicLimitProblem(stored, stored, 5)).toBeNull()
    expect(topicLimitProblem(stored.slice(1), stored, 5)).toBeNull()
    expect(topicLimitProblem([...stored, 'h'], stored, 5)).toMatch(/Choose up to 5 interests/)
    expect(topicLimitProblem(['a', 'b', 'c', 'd', 'e', 'f'], [], 5)).toMatch(/Choose up to 5/)
  })

  it('kinds of posts stand for the taxonomy purposes (asking folded into Start conversations)', () => {
    expect(postKinds(NODES).map((k) => k.name)).toEqual(['Teach and educate', 'Inspire and encourage', 'Share my life', 'Entertain', 'Start conversations'])
    expect(purposesOf(['teach', 'conversations'], NODES)).toEqual(['pur.educate', 'pur.equip', 'pur.connect', 'pur.ask'])
  })

  it('the background description limit is the database one: 200 characters (P17)', () => {
    expect(DESCRIPTION_MAX).toBe(200)
  })
})

describe('the preferences data layer', () => {
  function client(answers: Record<string, { data?: unknown; error?: unknown }>) {
    const rpcs: string[] = []
    return {
      rpcs,
      c: { rpc: async (fn: string) => (rpcs.push(fn), { data: answers[fn]?.data ?? null, error: answers[fn]?.error ?? null }) } as unknown as SupabaseClient,
    }
  }
  it('sets the introduction with app_set_member_introduction, never app_set_focus_intents', async () => {
    const { c, rpcs } = client({ app_set_member_introduction: { data: { available: true, introduction: [{ choice: 'connect' }] } } })
    const f = await createMemberPreferencesApi(c).setIntroduction(['connect'])
    expect(f.introduction).toEqual(['connect'])
    expect(rpcs).toEqual(['app_set_member_introduction'])
    expect('setFocusIntents' in createMemberPreferencesApi(c)).toBe(false)
  })
  it("reads the own observed summary, null before the migration", async () => {
    const missing = client({ app_observed_creator_profile: { error: { code: 'PGRST202', message: 'Could not find the function public.app_observed_creator_profile without parameters in the schema cache' } } })
    expect(await createMemberPreferencesApi(missing.c).observedSummary()).toBeNull()
    const on = client({ app_observed_creator_profile: { data: { available: true, topics: [{ id: 'top.a', label: 'A', posts: 2 }], purposes: [] } } })
    expect(await createMemberPreferencesApi(on.c).observedSummary()).toEqual({ available: true, topics: [{ id: 'top.a', label: 'A' }], purposes: [] })
  })
  it('no screen calls the superseded app_set_focus_intents', () => {
    const files: string[] = []
    const walk = (d: string) => {
      for (const n of readdirSync(d)) {
        const p = join(d, n)
        if (statSync(p).isDirectory()) walk(p)
        else if (/\.tsx?$/.test(n) && !/\.test\.tsx?$/.test(n)) files.push(p)
      }
    }
    walk(join(__dirname))
    const users = files.filter((f) => /setFocusIntents\s*\(|['"]app_set_focus_intents['"]/.test(readFileSync(f, 'utf8')))
    expect(users.map((f) => f.replace(/\\/g, '/').replace(/.*src\/app\//, ''))).toEqual(['api/focus.ts'])
  })
})

// Onboarding correction (founder-approved, on SP-ACT-001 R1.10): after the welcome screens and the name, first run asks
// what brings you to Splitpost, your interests, what matters to you right now (optional) and, only after Create and
// share, what you share; each saved with the call Settings already uses. Then Discover.
const progressText = () => screen.getByRole('progressbar').getAttribute('aria-valuetext')
/** Founder directive B3: the optional photo step is always the last of first run; "I'll do this later" goes straight in. */
async function skipPhoto() {
  const step = await screen.findByTestId('first-run-photo')
  fireEvent.click(within(step).getByRole('button', { name: "I'll do this later" }))
}
const pressed = (name: string) => screen.getByRole('button', { name }).getAttribute('aria-pressed')

describe('first run with the switches on: what brings you, interests, what matters, then (Create and share) what you share', () => {
  it('what brings you is a multi-select of the three introductions, saved with app_set_member_introduction', async () => {
    const { api, calls } = makeApi({ features: ALL_ON, onboarded: false })
    renderAt('/app', api)
    expect(await screen.findByTestId('first-run-intention')).toBeTruthy()
    expect(screen.queryByTestId('welcome-screens')).toBeNull()
    expect(progressText()).toBe('Step 2 of 5: What brings you')
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('What brings you to Splitpost?')
    expect(screen.getByText('Select all that apply.')).toBeTruthy()
    const options = within(screen.getByRole('group')).getAllByRole('button')
    expect(options.map((b) => b.textContent)).toEqual(['Learn and explore', 'Connect with people', 'Create and share'])
    // No account types: plain toggles, any number of them.
    expect(screen.queryAllByRole('radio')).toHaveLength(0)
    expect((screen.getByRole('button', { name: 'Continue' }) as HTMLButtonElement).disabled).toBe(true)
    press('Learn and explore')
    press('Connect with people')
    expect([pressed('Learn and explore'), pressed('Connect with people'), pressed('Create and share')]).toEqual(['true', 'true', 'false'])
    press('Continue')
    expect(await screen.findByTestId('first-run-interests')).toBeTruthy()
    expect(calls).toContainEqual(['setIntroduction', ['learn_explore', 'connect']])
    expect(progressText()).toBe('Step 3 of 5: Your interests')
  })

  it('design_v2 (onboarding concept): the interests step asks "What do you want to see more of?", Continue first and full width, Skip still there', async () => {
    const { api } = makeApi({ features: { ...ALL_ON, designV2: true }, onboarded: false, prefs: fakePrefs([], { focus: { introduction: ['connect'] } }) })
    renderAt('/app', api)
    expect(await screen.findByTestId('first-run-interests')).toBeTruthy()
    await waitFor(() => expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('What do you want to see more of?'))
    expect(screen.getByTestId('interests-intro').textContent).toBe('Pick a few.')
    expect(screen.getByText('You can always change these later.')).toBeTruthy()
    const go = screen.getByTestId('interests-continue')
    expect(go.className).toMatch(/\bw-full\b/)
    expect(go.className).toMatch(/\border-first\b/)
    expect(screen.getByTestId('interests-skip-bottom')).toBeTruthy()
  })

  it('design_v3 (v8.3, the concept board): photo tiles, the founder\'s line, at least three before Continue, "Skip for now" kept', async () => {
    const calls: Call[] = []
    const { api } = makeApi({ features: { ...ALL_ON, designV2: true, designV3: true }, onboarded: false, calls, prefs: fakePrefs(calls, { focus: { introduction: ['connect'] } }) })
    renderAt('/app', api)
    const setup = await screen.findByTestId('first-run-interests')
    await waitFor(() => expect(setup.getAttribute('data-look')).toBe('v8'))
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('What are you into?')
    expect(screen.getByTestId('interests-intro').textContent).toBe('Pick at least three. We use them for Discover and your first Clique ideas.')
    expect(within(setup).getByText(/^Step 3 of 5/)).toBeTruthy()
    // The board's screen: no progress bar, no bottom skip; the tiles are the same toggle buttons.
    expect(screen.queryByRole('progressbar')).toBeNull()
    expect(screen.queryByTestId('interests-skip-bottom')).toBeNull()
    expect(screen.getByTestId('interests-skip-top').textContent).toBe('Skip for now')
    await screen.findByRole('button', { name: 'Gaming' })
    expect(screen.getByRole('button', { name: 'Gaming' }).getAttribute('data-tile')).toBe('true')
    const go = () => screen.getByTestId('interests-continue') as HTMLButtonElement
    expect(go().textContent).toBe('Continue · 0 picked')
    expect(go().disabled).toBe(true)
    press('Food')
    press('Gaming')
    expect(go().textContent).toBe('Continue · 2 picked')
    expect(go().disabled).toBe(true)
    expect(screen.getByText('Pick 1 more to continue.')).toBeTruthy()
    press('Music')
    expect(go().textContent).toBe('Continue · 3 picked')
    expect(go().disabled).toBe(false)
    fireEvent.click(go())
    await waitFor(() => expect(calls.find((c) => c[0] === 'saveDetails')).toBeTruthy())
    expect((calls.find((c) => c[0] === 'saveDetails')![1] as ProfileDetails).topics).toHaveLength(3)
  })

  it('design_v3: "Skip for now" still leaves with fewer than three, saving what was picked', async () => {
    const calls: Call[] = []
    const { api } = makeApi({ features: { ...ALL_ON, designV2: true, designV3: true }, onboarded: false, calls, prefs: fakePrefs(calls, { focus: { introduction: ['connect'] } }) })
    renderAt('/app', api)
    await screen.findByRole('button', { name: 'Gaming' })
    press('Gaming')
    fireEvent.click(screen.getByTestId('interests-skip-top'))
    await waitFor(() => expect(calls.find((c) => c[0] === 'saveDetails')).toBeTruthy())
    expect((calls.find((c) => c[0] === 'saveDetails')![1] as ProfileDetails).topics).toEqual(['gaming'])
  })

  it('interests have no limit and "You can always change these later."; what matters is optional, private, and saved with app_set_focus_areas only where consented', async () => {
    const calls: Call[] = []
    const { api } = makeApi({ features: ALL_ON, onboarded: false, calls, prefs: fakePrefs(calls, { focus: { introduction: ['connect'] } }) })
    renderAt('/app', api)
    // Already answered: what brings you is not asked again.
    const setup = await screen.findByTestId('first-run-interests')
    expect(screen.queryByTestId('first-run-intention')).toBeNull()
    expect(progressText()).toBe('Step 3 of 5: Your interests')
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('What are you into?')
    expect(screen.getByText("Choose what you'd like to see more of.")).toBeTruthy()
    expect(await screen.findByText('You can always change these later.')).toBeTruthy()
    expect(within(setup).queryAllByRole('checkbox')).toHaveLength(0)
    await screen.findByRole('button', { name: 'Gaming' })
    for (const t of ['Food', 'Money', 'Tech', 'Music', 'Film', 'Comedy', 'Gaming']) press(t)
    expect(screen.getByTestId('topic-progress').textContent).toBe('7 chosen')
    press('Continue')
    expect(await screen.findByTestId('first-run-aspirations')).toBeTruthy()
    const saved = calls.find((c) => c[0] === 'saveDetails')![1] as ProfileDetails
    expect(saved.topics).toHaveLength(7)
    expect(progressText()).toBe('Step 4 of 5: What matters')
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('What matters to you right now?')
    expect(screen.getByText('Help us make Splitpost more relevant to you.')).toBeTruthy()
    expect(screen.getByText(/never used for ads/)).toBeTruthy()
    // The life areas only (interests were the step before), "Something else" left out.
    await screen.findByTestId('aspirations-picker')
    expect(screen.queryByText('Everyday life and fun')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Something else, or not sure yet' })).toBeNull()
    press('Starting or running a business')
    press('Budgeting and paying off debt')
    // A sensitive area: its consent, unticked; nothing in it is saved until ticked.
    const consent = screen.getByTestId('focus-consent')
    expect((within(consent).getByRole('checkbox') as HTMLInputElement).checked).toBe(false)
    expect(screen.getByRole('button', { name: 'Skip for now' })).toBeTruthy()
    press('Continue')
    await skipPhoto()
    expect(await screen.findByRole('heading', { name: 'Discover', level: 1 })).toBeTruthy()
    expect(calls).toContainEqual(['setFocusAreas', [{ id: 'dom.career.business', priority: false }]])
    expect(names(calls)).not.toContain('grantFocusConsent')
    expect(names(calls)).not.toContain('saveCreatorProfile')
  })

  it('with consent ticked, a sensitive choice is saved after app_grant_focus_consent', async () => {
    const calls: Call[] = []
    const { api } = makeApi({ features: ALL_ON, onboarded: true, calls, prefs: fakePrefs(calls, { focus: { introduction: ['connect'] } }) })
    window.localStorage.setItem(`splitpost.first-run.${ME.id}`, 'aspirations')
    renderAt('/app', api)
    await screen.findByTestId('aspirations-picker')
    press('Budgeting and paying off debt')
    fireEvent.click(within(screen.getByTestId('focus-consent')).getByRole('checkbox'))
    press('Continue')
    await skipPhoto()
    await screen.findByRole('heading', { name: 'Discover', level: 1 })
    expect(calls).toEqual([
      ['grantFocusConsent', 'dim.finances', 'focus-consent-finances-v1'],
      ['setFocusAreas', [{ id: 'dom.finances.debt_budgeting', priority: false }]],
    ])
  })

  it('Create and share adds what you share (app_set_creator_profile): topics from the interests, five ways to share, background without faith', async () => {
    const { api, calls } = makeApi({ features: ALL_ON, onboarded: false })
    renderAt('/app', api)
    await screen.findByTestId('first-run-intention')
    press('Create and share')
    press('Continue')
    await screen.findByTestId('first-run-interests')
    expect(progressText()).toBe('Step 3 of 6: Your interests')
    fireEvent.click(await screen.findByRole('button', { name: 'Food' }))
    press('Continue')
    await screen.findByTestId('first-run-aspirations')
    expect(progressText()).toBe('Step 4 of 6: What matters')
    fireEvent.click(screen.getByTestId('first-run-skip'))
    expect(await screen.findByTestId('first-run-creator')).toBeTruthy()
    expect(progressText()).toBe('Step 5 of 6: What you share')
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('What do you love to share?')
    expect(await screen.findByRole('group', { name: 'How do you like to share?' })).toBeTruthy()
    expect(screen.getByRole('group', { name: 'What shapes your perspective?' })).toBeTruthy()
    // Topics start from the interests just chosen.
    await waitFor(() => expect(pressed('Food & cooking')).toBe('true'))
    expect(pressed('Money & business')).toBe('false')
    expect(within(screen.getByTestId('creator-kinds')).getAllByRole('button').map((b) => b.textContent)).toEqual([
      'Teach and educate',
      'Inspire and encourage',
      'Share my life',
      'Entertain',
      'Start conversations',
    ])
    expect(within(screen.getByTestId('creator-background')).getAllByRole('button').map((b) => b.textContent)).toEqual(['Everyday life'])
    // No credentials and no separate creator registration.
    expect(screen.queryAllByRole('textbox')).toHaveLength(0)
    press('Teach and educate')
    press('Everyday life')
    press('Continue')
    // The optional photo step is last, after what you share.
    expect(await screen.findByTestId('first-run-photo')).toBeTruthy()
    expect(progressText()).toBe('Step 6 of 6: Profile picture')
    await skipPhoto()
    expect(await screen.findByRole('heading', { name: 'Discover', level: 1 })).toBeTruthy()
    expect(calls).toContainEqual(['saveCreatorProfile', { subjects: ['int.food'], purposes: ['pur.educate', 'pur.equip'], background: [{ type: 'bkg.everyday_life' }] }])
    expect(names(calls)).not.toContain('setFocusAreas')
    expect(window.localStorage.getItem(`splitpost.first-run.${ME.id}`)).toBeNull()
  })

  it('interrupted after interests, the member resumes on the next step (not the welcome or the earlier steps); finished, first run never comes back', async () => {
    const calls: Call[] = []
    const prefs = fakePrefs(calls)
    const { api } = makeApi({ features: ALL_ON, onboarded: false, calls, prefs })
    renderAt('/app', api)
    await screen.findByTestId('first-run-intention')
    press('Create and share')
    press('Continue')
    await screen.findByTestId('first-run-interests')
    fireEvent.click(screen.getByTestId('interests-skip-top'))
    await screen.findByTestId('first-run-aspirations')
    // The tab closes here. Next visit: straight back to what matters.
    cleanup()
    renderAt('/app', api)
    expect(await screen.findByTestId('first-run-aspirations')).toBeTruthy()
    expect(screen.queryByTestId('welcome-screens')).toBeNull()
    fireEvent.click(screen.getByTestId('first-run-skip'))
    await screen.findByTestId('first-run-creator')
    cleanup()
    renderAt('/app', api)
    expect(await screen.findByTestId('first-run-creator')).toBeTruthy()
    await screen.findByTestId('creator-kinds')
    fireEvent.click(screen.getByTestId('first-run-skip'))
    await screen.findByTestId('first-run-photo')
    // Interrupted again: the photo step comes back, and only it.
    cleanup()
    renderAt('/app', api)
    expect(await screen.findByTestId('first-run-photo')).toBeTruthy()
    await skipPhoto()
    expect(await screen.findByRole('heading', { name: 'Discover', level: 1 })).toBeTruthy()
    cleanup()
    renderAt('/app', api)
    expect(await screen.findByRole('heading', { name: 'Home' })).toBeTruthy()
    expect(screen.queryByRole('progressbar')).toBeNull()
    // Skip saved nothing on the optional steps.
    expect(names(calls)).toEqual(['setIntroduction', 'saveDetails'])
  })

  for (const where of ['top', 'bottom'] as const) {
    it(`"Skip for now" (${where}) on interests is one tap: the interests picked are kept, and the next step follows`, async () => {
      const calls: Call[] = []
      const { api } = makeApi({ features: ALL_ON, onboarded: false, calls, prefs: fakePrefs(calls, { focus: { introduction: ['learn_explore'] } }) })
      renderAt('/app', api)
      await screen.findByTestId('first-run-interests')
      expect(screen.getAllByRole('button', { name: 'Skip for now' })).toHaveLength(2)
      fireEvent.click(await screen.findByRole('button', { name: 'Food' }))
      fireEvent.click(screen.getByRole('button', { name: 'Music' }))
      fireEvent.click(screen.getByTestId(`interests-skip-${where}`))
      expect(await screen.findByTestId('first-run-aspirations')).toBeTruthy()
      // Skip puts off the rest of onboarding, not the member's choices: what they picked is saved, and nothing else.
      expect(names(calls)).toEqual(['saveDetails'])
      expect(calls[0][1]).toEqual({ identity: 'both', bio: 'Home cook', followReason: null, topics: ['food', 'music'] })
      fireEvent.click(screen.getByTestId('first-run-skip'))
      await skipPhoto()
      expect(await screen.findByRole('heading', { name: 'Discover', level: 1 })).toBeTruthy()
      expect(names(calls)).toEqual(['saveDetails'])
    })
  }

  it('an existing member who finished first run sees no welcome screens and no first run, even on a new device', async () => {
    const { api, calls } = makeApi({ features: ALL_ON, onboarded: true })
    render(
      <AuthProvider client={auth}>
        <MemoryRouter initialEntries={['/app']}>
          <Routes>
            <Route path="/app/*" element={<MemberRoutes api={api} />} />
          </Routes>
        </MemoryRouter>
      </AuthProvider>,
    )
    expect(await screen.findByRole('heading', { name: 'Home' })).toBeTruthy()
    await settle()
    expect(screen.queryByTestId('welcome-screens')).toBeNull()
    expect(screen.queryByTestId('first-run-intention')).toBeNull()
    expect(names(calls)).not.toContain('setIntroduction')
  })

  it('what matters lists the life areas related to the chosen interests first (needs matrix "explores"), hiding none', () => {
    const groups = mattersGroups(NODES, null)
    const nodes = [...NODES, node('top.side_hustles', 'topic', 'Side hustles', { parent: 'int.money' })]
    const ordered = relevantGroupsFirst(groups, nodes, [{ from: 'dim.career', relation: 'explores', to: 'top.side_hustles' }], ['money'])
    expect(ordered.map((g) => g.id)).toEqual(['dim.career', 'dim.relationships', 'dim.finances'])
    expect(relevantGroupsFirst(groups, nodes, [{ from: 'dim.career', relation: 'explores', to: 'top.side_hustles' }], ['food'])).toEqual(groups)
    expect(relevantGroupsFirst(groups, nodes, [], ['money'])).toEqual(groups)
  })
})

describe('first run with the switches off: name and one optional interests screen, with its limit of 5', () => {
  for (const [label, features] of [
    ['all off', {}],
    ['member_preferences off', { focusAreas: true, creatorProfiles: true }],
    ['focus_areas off', { memberPreferences: true }],
  ] as Array<[string, Partial<Features>]>) {
    it(`${label}: interests with the limit of 5, and nothing of the 08 questions`, async () => {
      const { api, calls } = makeApi({ features, onboarded: false })
      renderAt('/app', api)
      expect(await screen.findByRole('heading', { name: 'What are you into?' })).toBeTruthy()
      expect(screen.getByRole('progressbar').getAttribute('aria-valuetext')).toBe('Step 2 of 3: Your interests')
      expect(await screen.findByText('You can always change these later.')).toBeTruthy()
      expect(screen.getByTestId('topic-progress').textContent).toBe('Nothing chosen yet.')
      for (const t of ['Food', 'Money', 'Tech', 'Music', 'Film']) press(t)
      expect((screen.getByRole('button', { name: 'Comedy' }) as HTMLButtonElement).disabled).toBe(true)
      expect(screen.queryByTestId('first-run-intention')).toBeNull()
      await settle()
      expect(calls.filter((c) => c[0] !== 'saveDetails')).toEqual([])
      press('Continue')
      await skipPhoto()
      expect(await screen.findByRole('heading', { name: 'Discover', level: 1 })).toBeTruthy()
      expect(screen.queryByTestId('first-run-aspirations')).toBeNull()
    })
  }
  it('a data layer without the preferences (member Production) has the same screen even with the switches reported on', async () => {
    const { api } = makeApi({ features: ALL_ON, onboarded: false, prefs: null })
    renderAt('/app', api)
    expect(await screen.findByRole('heading', { name: 'What are you into?' })).toBeTruthy()
    expect(screen.getByRole('progressbar').getAttribute('aria-valuetext')).toBe('Step 2 of 3: Your interests')
    expect(await screen.findByText('You can always change these later.')).toBeTruthy()
  })
})

describe('asked in context (SP-ACT-001 R1.10): intent and what you share on Create, Tune For you on Discover', () => {
  it('intent is asked on Create (app_set_member_introduction), then What you share is offered, linking to Settings; Not now is remembered', async () => {
    const { api, calls } = makeApi({ features: ALL_ON })
    renderAt('/app/new', api)
    const intent = await screen.findByTestId('intent-prompt')
    expect(within(intent).getByRole('heading', { name: 'What would you like to do on Splitpost?' })).toBeTruthy()
    expect(screen.queryByTestId('sharing-prompt')).toBeNull()
    const save = within(intent).getByRole('button', { name: 'Save' }) as HTMLButtonElement
    expect(save.disabled).toBe(true)
    fireEvent.click(within(intent).getByRole('button', { name: 'Create and share' }))
    fireEvent.click(save)
    await waitFor(() => expect(calls).toContainEqual(['setIntroduction', ['create_share']]))
    expect(await screen.findByTestId('intent-saved')).toBeTruthy()
    const sharing = await screen.findByTestId('sharing-prompt')
    expect(within(sharing).getByRole('link', { name: 'Add in Settings' }).getAttribute('href')).toBe('/app/settings/sharing')
    fireEvent.click(within(sharing).getAllByRole('button', { name: 'Not now' })[0])
    expect(screen.queryByTestId('sharing-prompt')).toBeNull()
    // Nothing was saved to the creator profile from here.
    expect(names(calls)).not.toContain('saveCreatorProfile')
    cleanup()
    renderAt('/app/new', api)
    await screen.findByRole('textbox', { name: 'Write a post' }).catch(() => undefined)
    await settle()
    expect(screen.queryByTestId('intent-prompt')).toBeNull()
    expect(screen.queryByTestId('sharing-prompt')).toBeNull()
  })

  it('Not now on intent asks nothing and goes on to What you share; an answered intent and a filled creator profile ask nothing', async () => {
    const { api, calls } = makeApi({ features: ALL_ON })
    renderAt('/app/new', api)
    const intent = await screen.findByTestId('intent-prompt')
    fireEvent.click(within(intent).getAllByRole('button', { name: 'Not now' })[1])
    expect(await screen.findByTestId('sharing-prompt')).toBeTruthy()
    expect(names(calls)).not.toContain('setIntroduction')
    cleanup()
    window.localStorage.clear()
    const done = fakePrefs([], { focus: { introduction: ['connect'] }, profile: { subjects: [{ id: 'int.food', kind: 'interest', label: 'Food & cooking' }] } })
    renderAt('/app/new', makeApi({ features: ALL_ON, prefs: done }).api)
    await settle()
    await settle()
    expect(screen.queryByTestId('intent-prompt')).toBeNull()
    expect(screen.queryByTestId('sharing-prompt')).toBeNull()
  })

  it('without creator_profiles, What you share is not offered; with the switches off, nothing is asked on Create', async () => {
    const { api } = makeApi({ features: { focusAreas: true, memberPreferences: true }, prefs: fakePrefs([], { focus: { introduction: ['connect'] } }) })
    renderAt('/app/new', api)
    await settle()
    await settle()
    expect(screen.queryByTestId('sharing-prompt')).toBeNull()
    cleanup()
    const off = makeApi({ features: {} })
    renderAt('/app/new', off.api)
    await settle()
    await settle()
    expect(screen.queryByTestId('intent-prompt')).toBeNull()
    expect(screen.queryByTestId('sharing-prompt')).toBeNull()
    expect(off.calls).toEqual([])
  })

  it('Tune For you waits for a few Discover visits, only while nothing is chosen, and links to Make Splitpost yours (consents asked there, unticked)', async () => {
    const { api } = makeApi({ features: ALL_ON })
    for (let visit = 1; visit <= 2; visit++) {
      renderAt('/app/discover', api)
      await screen.findByRole('heading', { name: 'Discover', level: 1 })
      await settle()
      expect(screen.queryByTestId('tune-discover'), `visit ${visit}`).toBeNull()
      cleanup()
    }
    renderAt('/app/discover', api)
    const tune = await screen.findByTestId('tune-discover')
    expect(tune.textContent).toMatch(/sensitive areas are used only if you tick to allow it/)
    expect(within(tune).getByRole('link', { name: 'Tune For you' }).getAttribute('href')).toBe('/app/settings/discover')
    // Where it leads: each sensitive area's consent is next to it, unticked until ticked.
    cleanup()
    renderAt('/app/settings/discover', api)
    fireEvent.click(await screen.findByTestId('yours-matters-edit'))
    press('Saving and building wealth')
    expect((within(screen.getByTestId('focus-consent')).getByRole('checkbox') as HTMLInputElement).checked).toBe(false)
    cleanup()
    renderAt('/app/discover', api)
    fireEvent.click(within(await screen.findByTestId('tune-discover')).getByRole('button', { name: 'Not now' }))
    expect(screen.queryByTestId('tune-discover')).toBeNull()
    cleanup()
    renderAt('/app/discover', api)
    await screen.findByRole('heading', { name: 'Discover', level: 1 })
    await settle()
    expect(screen.queryByTestId('tune-discover')).toBeNull()
  })

  it('no Tune For you once something matters is chosen, or with the switches off', async () => {
    const chosen = fakePrefs([], {
      focus: { selections: [{ id: 'dom.career.business', kind: 'domain', dimension: 'dim.career', priority: false, label: 'Business', status: 'active', mergedInto: null, updatedAt: null }] },
    })
    for (const api of [makeApi({ features: ALL_ON, prefs: chosen }).api, makeApi({ features: {} }).api]) {
      for (let visit = 1; visit <= 3; visit++) {
        renderAt('/app/discover', api)
        await screen.findByRole('heading', { name: 'Discover', level: 1 })
        await settle()
        expect(screen.queryByTestId('tune-discover')).toBeNull()
        cleanup()
      }
      window.localStorage.clear()
    }
  })
})

// Founder directive A: interests are personalization, edited in Settings › Discover and interests (Make Splitpost yours
// while its switches are on), never in Edit profile. The limits are the same wherever they are edited.
async function openInterests(api: AppApi) {
  renderAt('/app/settings/discover', api)
  fireEvent.click(await screen.findByTestId('discover-settings-edit-interests'))
}
describe('the interest limit where interests are edited', () => {
  it('member_preferences on: no limit of 5 and no "suggest 3, up to 5" wording', async () => {
    // member_preferences on, focus_areas off: Discover and interests, with the lifted limit.
    const { api, calls } = makeApi({ features: { memberPreferences: true }, topics: ['food'] })
    await openInterests(api)
    const progress = await screen.findByTestId('topic-progress')
    await waitFor(() => expect(progress.textContent).toBe('1 chosen'))
    expect(screen.queryByText(/We suggest at least 3/)).toBeNull()
    for (const t of ['Money', 'Tech', 'Music', 'Film', 'Comedy', 'Gaming']) press(t)
    expect(progress.textContent).toBe('7 chosen')
    press('Save interests')
    await waitFor(() => expect(names(calls)).toContain('saveDetails'))
    expect((calls.find((c) => c[0] === 'saveDetails')![1] as ProfileDetails).topics).toHaveLength(7)
  })

  it('member_preferences off: the limit of 5 and its wording, as before', async () => {
    const { api } = makeApi({ features: {}, topics: ['food', 'money', 'tech', 'music', 'film'] })
    await openInterests(api)
    expect(await screen.findByText(/We suggest at least 3\. You can choose up to 5/)).toBeTruthy()
    expect(screen.getByTestId('topic-progress').textContent).toBe("5 of 5 chosen, the most you can pick.")
    expect((screen.getByRole('button', { name: 'Comedy' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('off after on: more than 5 stored interests save unchanged; only newly added ones are refused', async () => {
    const stored = ['food', 'money', 'tech', 'music', 'film', 'comedy', 'gaming']
    const { api, calls } = makeApi({ features: {}, topics: stored })
    await openInterests(api)
    const progress = await screen.findByTestId('topic-progress')
    expect(progress.textContent).toMatch(/7 chosen\. You can keep these/)
    // Unchanged: saves.
    press('Save interests')
    await waitFor(() => expect(names(calls)).toContain('saveDetails'))
    expect((calls.find((c) => c[0] === 'saveDetails')![1] as ProfileDetails).topics).toEqual(stored)
    expect(screen.queryByRole('alert')).toBeNull()
    // Removing one still saves.
    press('Gaming')
    press('Save interests')
    await waitFor(() => expect(calls.filter((c) => c[0] === 'saveDetails')).toHaveLength(2))
    // Adding one that wasn't stored is refused (the picker also stays full).
    expect((screen.getByRole('button', { name: 'Travel' }) as HTMLButtonElement).disabled).toBe(true)
  })
})

describe('Settings › Make Splitpost yours (03)', () => {
  it('replaces Discover and interests while the switches are on; members can view, change, pause and clear', async () => {
    const calls: Call[] = []
    const prefs = fakePrefs(calls, {
      focus: {
        introduction: ['connect'],
        selections: [{ id: 'dom.career.business', kind: 'domain', dimension: 'dim.career', priority: true, label: 'Starting or running a business', status: 'active', mergedInto: null, updatedAt: null }],
      },
    })
    const { api } = makeApi({ features: ALL_ON, prefs, calls })
    renderAt('/app/settings', api)
    const list = await screen.findByTestId('settings-list')
    await waitFor(() => expect(within(list).getByRole('link', { name: /Make Splitpost yours/ }).getAttribute('href')).toBe('/app/settings/discover'))
    expect(within(list).getByRole('link', { name: /What you share/ }).getAttribute('href')).toBe('/app/settings/sharing')
    cleanup()

    renderAt('/app/settings/discover', api)
    expect(await screen.findByRole('heading', { name: 'Make Splitpost yours', level: 1 })).toBeTruthy()
    const matters = await screen.findByTestId('yours-matters')
    expect(within(matters).getByText('Starting or running a business')).toBeTruthy()
    const now = screen.getByTestId('yours-now')
    expect(within(now).getByRole('button', { name: 'Remove Starting or running a business from right now' })).toBeTruthy()

    // The introduction: changeable here.
    fireEvent.click(within(screen.getByTestId('yours-intro')).getByRole('button', { name: 'Learn and explore' }))
    await waitFor(() => expect(calls).toContainEqual(['setIntroduction', ['connect', 'learn_explore']]))

    // Pause without deleting.
    fireEvent.click(screen.getByTestId('yours-use-switch'))
    await waitFor(() => expect(calls).toContainEqual(['setFocusPaused', true]))
    expect(await screen.findByText(/Paused\. Discover shows a varied mix/)).toBeTruthy()

    // Change: add a sensitive area with consent; withdraw it again by unticking.
    fireEvent.click(screen.getByTestId('yours-matters-edit'))
    press('Raising children')
    fireEvent.click(within(screen.getByTestId('focus-consent')).getByRole('checkbox'))
    fireEvent.click(screen.getByTestId('yours-matters-save'))
    await waitFor(() => expect(calls).toContainEqual(['grantFocusConsent', 'dim.relationships', 'focus-consent-relationships-v1']))
    await waitFor(() => expect(within(screen.getByTestId('yours-matters')).getByText('Raising children')).toBeTruthy())
    fireEvent.click(screen.getByTestId('yours-matters-edit'))
    fireEvent.click(within(screen.getByTestId('focus-consent')).getByRole('checkbox'))
    expect(screen.getByText(/Saving withdraws your consent for that area/)).toBeTruthy()
    fireEvent.click(screen.getByTestId('yours-matters-save'))
    await waitFor(() => expect(calls).toContainEqual(['withdrawFocusConsent', 'dim.relationships']))

    // Clear all, after a confirmation.
    fireEvent.click(screen.getByTestId('yours-clear-ask'))
    expect(screen.getByText(/Who you follow stays\. This can't be undone\./)).toBeTruthy()
    fireEvent.click(within(screen.getByRole('group', { name: 'Confirm clear' })).getByRole('button', { name: 'Clear all' }))
    await waitFor(() => expect(calls).toContainEqual(['clearMyFocus']))
    expect(await screen.findByText(/Cleared\. Discover shows a varied mix/)).toBeTruthy()
  })

  it('switches off: Discover and interests as before', async () => {
    const { api, calls } = makeApi({ features: {} })
    renderAt('/app/settings/discover', api)
    expect(await screen.findByRole('heading', { name: 'Discover and interests' })).toBeTruthy()
    await settle()
    expect(screen.queryByText('Make Splitpost yours')).toBeNull()
    expect(calls).toEqual([])
  })
})

describe('Settings › What you share (13a) and the summary from your posts (13b, 13c)', () => {
  it('private by default; each display switch on its own; background limited to 200 characters', async () => {
    const calls: Call[] = []
    const { api } = makeApi({ features: ALL_ON, prefs: fakePrefs(calls, { profile: { subjects: [{ id: 'int.food', kind: 'interest', label: 'Food & cooking' }] } }), calls })
    renderAt('/app/settings/sharing', api)
    const subjects = await screen.findByTestId('share-subjects')
    expect(within(subjects).getByText(/Off\. Private: only used to suggest your posts\./)).toBeTruthy()
    fireEvent.click(screen.getByTestId('share-subjects-show'))
    await waitFor(() => expect(calls).toContainEqual(['saveCreatorProfile', { visibility: { subjects: true } }]))
    expect(await within(subjects).findByText(/Your profile shows them as topics: Food & cooking\./)).toBeTruthy()
    expect(names(calls).filter((n) => n === 'saveCreatorProfile')).toHaveLength(1)

    // Background: the high sensitivity type waits for approved consent wording; the description counts to 200.
    const bg = screen.getByTestId('share-background')
    expect(within(bg).queryByRole('button', { name: 'Faith and personal values' })).toBeNull()
    expect(within(bg).getByText('0/200')).toBeTruthy()
    fireEvent.click(within(bg).getByRole('button', { name: 'Everyday life' }))
    fireEvent.change(within(bg).getByRole('textbox'), { target: { value: 'We paid off our family debt in four years.' } })
    fireEvent.click(screen.getByTestId('share-background-save'))
    await waitFor(() =>
      expect(calls).toContainEqual(['saveCreatorProfile', { background: [{ type: 'bkg.everyday_life' }], description: 'We paid off our family debt in four years.' }]),
    )
  })

  it('opting in needs a ticked use (observed-signal-v1, observed-display-v1); withdrawing stops both', async () => {
    const calls: Call[] = []
    const { api } = makeApi({ features: ALL_ON, prefs: fakePrefs(calls), calls })
    renderAt('/app/settings/sharing', api)
    fireEvent.click(await screen.findByTestId('share-summary-open'))
    const sheet = await screen.findByTestId('sheet')
    expect(await within(sheet).findByText('Weeknight meals')).toBeTruthy()
    const allow = within(sheet).getByTestId('summary-allow') as HTMLButtonElement
    expect(allow.disabled).toBe(true)
    fireEvent.click(within(sheet).getByTestId('summary-recs'))
    expect(allow.disabled).toBe(false)
    fireEvent.click(allow)
    await waitFor(() => expect(calls).toContainEqual(['optInObserved', 'recommendation_signal', 'observed-signal-v1']))
    expect(names(calls)).not.toContain('withdrawObserved')
    expect(await within(screen.getByTestId('share-summary')).findByText('On')).toBeTruthy()

    fireEvent.click(screen.getByTestId('share-summary-open'))
    const again = await screen.findByTestId('sheet')
    fireEvent.click(within(again).getByTestId('summary-pub'))
    fireEvent.click(within(again).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(calls).toContainEqual(['optInObserved', 'public_display', 'observed-display-v1']))

    fireEvent.click(await screen.findByTestId('share-summary-open'))
    fireEvent.click(within(await screen.findByTestId('sheet')).getByTestId('summary-withdraw'))
    await waitFor(() => expect(calls.filter((c) => c[0] === 'withdrawObserved').map((c) => c[1])).toEqual(['recommendation_signal', 'public_display']))
    expect(await within(screen.getByTestId('share-summary')).findByText('Off')).toBeTruthy()
  })

  it('opting in is not offered while observed_summary_consent is off', async () => {
    const { api } = makeApi({ features: { ...ALL_ON, observedSummaryConsent: false }, prefs: fakePrefs([], { consent: { available: false } }) })
    renderAt('/app/settings/sharing', api)
    await screen.findByTestId('share-subjects')
    await settle()
    expect(screen.queryByTestId('share-summary')).toBeNull()
  })
})

describe('your profile: what a creator shows (08b, founder directive A) and the later background prompt (00o10)', () => {
  it('shows only what the creator made public: topics as chips and More about me (collapsed); never their interests or what matters to them', async () => {
    const calls: Call[] = []
    const prefs = fakePrefs(calls, {
      focus: {
        introduction: ['create_share'],
        selections: [{ id: 'dom.career.business', kind: 'domain', dimension: 'dim.career', priority: true, label: 'Starting or running a business', status: 'active', mergedInto: null, updatedAt: null }],
      },
      profile: {
        subjects: [{ id: 'int.food', kind: 'interest', label: 'Food & cooking' }],
        purposes: [{ id: 'pur.educate', label: 'Educate' }],
        visibility: { subjects: true, purposes: true, outcomes: false, description: false },
      },
    })
    const { api } = makeApi({ features: ALL_ON, prefs, calls, postCount: 3, topics: ['music'] })
    renderAt('/app/profile', api)
    const chips = await screen.findByTestId('profile-topics')
    expect(within(chips).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Food & cooking'])
    const more = await screen.findByTestId('profile-more-about')
    const toggle = within(more).getByRole('button', { name: 'More about me' })
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    expect((screen.getByTestId('profile-more-about-panel') as HTMLElement).hidden).toBe(true)
    fireEvent.click(toggle)
    expect(toggle.getAttribute('aria-expanded')).toBe('true')
    const panel = screen.getByTestId('profile-more-about-panel')
    expect(panel.hidden).toBe(false)
    expect(within(panel).getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(['What I create'])
    expect(within(panel).getByText('Teach and educate')).toBeTruthy()
    fireEvent.click(toggle)
    expect(panel.hidden).toBe(true)
    // Private personalization never appears on the profile.
    const page = screen.getByTestId('profile').textContent ?? ''
    expect(page).not.toMatch(/Starting or running a business|Music/)
    // The background prompt is no longer between the profile and its posts; it is in Edit profile's creator information.
    expect(screen.queryByTestId('background-prompt')).toBeNull()
    cleanup()
    renderAt('/app/profile?edit=1', api)
    const prompt = await screen.findByTestId('background-prompt')
    expect(within(screen.getByTestId('edit-creator')).getByTestId('background-prompt')).toBe(prompt)
    fireEvent.click(within(prompt).getByRole('button', { name: "Don't ask again" }))
    expect(screen.getByTestId('background-prompt-closed').textContent).toMatch(/We won't ask again/)
    cleanup()
    renderAt('/app/profile?edit=1', api)
    await screen.findByTestId('edit-creator-link')
    await settle()
    expect(screen.queryByTestId('background-prompt')).toBeNull()
  })

  it('with nothing public, there is no topic row and no More about me at all', async () => {
    const prefs = fakePrefs([], {
      focus: { introduction: ['create_share'] },
      profile: { subjects: [{ id: 'int.food', kind: 'interest', label: 'Food & cooking' }], purposes: [{ id: 'pur.educate', label: 'Educate' }] },
    })
    const { api } = makeApi({ features: ALL_ON, prefs })
    renderAt('/app/profile', api)
    await screen.findByTestId('profile')
    await settle()
    expect(screen.queryByTestId('profile-topics')).toBeNull()
    expect(screen.queryByTestId('profile-more-about')).toBeNull()
  })

  it('nothing new on the profile with the switches off', async () => {
    const { api, calls } = makeApi({ features: {}, postCount: 5 })
    renderAt('/app/profile', api)
    await screen.findByTestId('profile')
    await settle()
    expect(screen.queryByTestId('profile-more-about')).toBeNull()
    expect(screen.queryByTestId('background-prompt')).toBeNull()
    expect(calls).toEqual([])
  })
})

// SP-ACT-001 R1.10 follow-ups (founder decisions): the prompts never block, wait exactly three Discover visits, are put
// off per device, every moved question stays in Settings, and the prompts read only the member's own answers.
describe('R1.10 follow-ups: in-context questions never block, are put off per device, and stay in Settings', () => {
  it('no compulsory tour: after the welcome screens, first run ends on Discover with no tour or prompt to take one', async () => {
    const { api } = makeApi({ features: ALL_ON, onboarded: false, named: false })
    // A brand-new member (no name yet): nothing about the tour or welcome on this device.
    render(
      <AuthProvider client={auth}>
        <MemoryRouter initialEntries={['/app']}>
          <Routes>
            <Route path="/app/*" element={<MemberRoutes api={api} />} />
          </Routes>
        </MemoryRouter>
      </AuthProvider>,
    )
    // The four welcome screens, once; then first run, and no tour.
    const region = await screen.findByTestId('welcome-screens')
    for (let i = 0; i < 3; i++) fireEvent.click(within(region).getByRole('button', { name: 'Next' }))
    fireEvent.click(within(region).getByRole('button', { name: "Let's get started" }))
    fireEvent.change(await screen.findByLabelText('Username'), { target: { value: 'ada' } })
    fireEvent.change(screen.getByLabelText('Display name'), { target: { value: 'Ada Okafor' } })
    press('Continue')
    fireEvent.click(await screen.findByRole('button', { name: 'Learn and explore' }))
    press('Continue')
    fireEvent.click(await screen.findByTestId('interests-skip-top'))
    fireEvent.click(await screen.findByTestId('first-run-skip'))
    await skipPhoto()
    expect(await screen.findByRole('heading', { name: 'Discover', level: 1 })).toBeTruthy()
    await settle()
    expect(screen.queryByTestId('app-tour')).toBeNull()
    expect(screen.queryByTestId('home-tour-entry')).toBeNull()
    expect(screen.queryByTestId('welcome-screens')).toBeNull()
  })

  it('the intent prompt on Create never blocks composing or publishing: a post goes out while it is open and unanswered', async () => {
    const { api, calls } = makeApi({ features: ALL_ON })
    // SP-PRODUCT-007 (visual first): an original post has a photo, so photos are on and the post carries one.
    const photoApi = api as unknown as Pick<AppApi, 'photoStatus' | 'uploadPhoto' | 'createPhotoPost'>
    photoApi.photoStatus = async () => true
    photoApi.uploadPhoto = async () => ({ uploadId: 'u1', width: 1600, height: 1067 })
    photoApi.createPhotoPost = async (body: string) => {
      calls.push(['createPost', body])
      return 'p-new'
    }
    renderAt('/app/new', api)
    const intent = await screen.findByTestId('intent-prompt')
    const box = screen.getByRole('textbox', { name: 'Write a post' }) as HTMLTextAreaElement
    expect(box.disabled).toBe(false)
    // The prompt comes after the composer, so it never sits between the member and Publish.
    expect(box.compareDocumentPosition(intent) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    fireEvent.change(box, { target: { value: 'Posting without answering anything' } })
    fireEvent.change(screen.getByTestId('media-input'), { target: { files: [new File([new Uint8Array(2000)], 'a.jpg', { type: 'image/jpeg' })] } })
    await waitFor(() => expect(screen.queryByTestId('composer-needs-media')).toBeNull())
    const publish = screen.getByRole('button', { name: 'Publish' }) as HTMLButtonElement
    expect(publish.disabled).toBe(false)
    fireEvent.click(publish)
    await waitFor(() => expect(calls).toContainEqual(['createPost', 'Posting without answering anything']))
    // Nothing was asked of the member on the way, and nothing was saved for them.
    expect(names(calls)).not.toContain('setIntroduction')
  })

  it('Tune For you shows from exactly the third Discover visit, and Not now puts it off on this device only', async () => {
    expect(TUNE_AFTER_VISITS).toBe(3)
    const { api, calls } = makeApi({ features: ALL_ON })
    const visit = async () => {
      cleanup()
      renderAt('/app/discover', api)
      await screen.findByRole('heading', { name: 'Discover', level: 1 })
      await settle()
      await settle()
      return screen.queryByTestId('tune-discover')
    }
    expect(await visit()).toBeNull()
    expect(await visit()).toBeNull()
    const tune = await visit()
    expect(tune).not.toBeNull()
    fireEvent.click(within(tune!).getByRole('button', { name: 'Not now' }))
    expect(screen.queryByTestId('tune-discover')).toBeNull()
    // Remembered on this device, as an interface preference: nothing about it is sent or saved for the member.
    expect(window.localStorage.getItem(`splitpost.tip.tune.${ME.id}`)).toBe('later')
    expect(calls).toEqual([])
    expect(await visit()).toBeNull()
    expect(await visit()).toBeNull()
    // Another device (nothing stored): the visits are counted afresh there, and it is offered again on the third.
    window.localStorage.clear()
    expect(await visit()).toBeNull()
    expect(await visit()).toBeNull()
    expect(await visit()).not.toBeNull()
  })

  it('Not now on the Create prompts is remembered on this device for this member, and never sent to the server', async () => {
    const { api, calls } = makeApi({ features: ALL_ON })
    renderAt('/app/new', api)
    fireEvent.click(within(await screen.findByTestId('intent-prompt')).getAllByRole('button', { name: 'Not now' })[1])
    fireEvent.click(within(await screen.findByTestId('sharing-prompt')).getAllByRole('button', { name: 'Not now' })[1])
    expect(window.localStorage.getItem(`splitpost.tip.intent.${ME.id}`)).toBe('later')
    expect(window.localStorage.getItem(`splitpost.tip.sharing.${ME.id}`)).toBe('later')
    expect(names(calls)).toEqual([])
    // The same device later: nothing is asked.
    cleanup()
    renderAt('/app/new', api)
    await screen.findByRole('textbox', { name: 'Write a post' })
    await settle()
    await settle()
    expect(screen.queryByTestId('intent-prompt')).toBeNull()
    expect(screen.queryByTestId('sharing-prompt')).toBeNull()
    // Another device: asked again, because the answer itself was never given.
    cleanup()
    window.localStorage.clear()
    renderAt('/app/new', api)
    expect(await screen.findByTestId('intent-prompt')).toBeTruthy()
  })

  it('every question that left first run has a path from Settings', async () => {
    const { api } = makeApi({ features: ALL_ON })
    renderAt('/app/settings', api)
    const list = await screen.findByTestId('settings-list')
    const href = (name: string) => within(list).getByRole('link', { name: new RegExp(name) }).getAttribute('href')
    // The list renders before the feature switches load (the row reads "Discover and interests" until then), so wait
    // for the switched-on label before reading any row.
    await within(list).findByRole('link', { name: /Make Splitpost yours/ })
    // Intent, what matters and its consents: Make Splitpost yours.
    expect(href('Make Splitpost yours')).toBe('/app/settings/discover')
    // What you share: its own row (creator_profiles on).
    expect(href('What you share')).toBe('/app/settings/sharing')
    // The tour and the welcome: Help & getting started.
    expect(href('Help & getting started')).toBe('/app/help')
    expect(within(list).getByTestId('settings-help').textContent).toMatch(/App tour/)
    cleanup()
    renderAt('/app/settings/discover', api)
    const intro = await screen.findByTestId('yours-intro')
    expect(within(intro).getByRole('button', { name: 'Create and share' })).toBeTruthy()
    fireEvent.click(await screen.findByTestId('yours-matters-edit'))
    press('Saving and building wealth')
    expect((within(screen.getByTestId('focus-consent')).getByRole('checkbox') as HTMLInputElement).checked).toBe(false)
    // Bio, picture and why follow: About you leads to Edit profile (interests stay here, in What matters).
    expect(screen.getByTestId('yours-edit-profile').getAttribute('href')).toBe('/app/profile?edit=1')
    cleanup()
    renderAt('/app/settings/sharing', api)
    expect(await screen.findByTestId('share-subjects')).toBeTruthy()
    expect(screen.getByTestId('share-kinds')).toBeTruthy()
    cleanup()
    renderAt('/app/profile?edit=1', api)
    expect(await screen.findByLabelText('Short bio')).toBeTruthy()
    expect(screen.getByLabelText('Why should people follow you?')).toBeTruthy()
    // Edit profile's four sections (founder directive A); interests are not among them.
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent).filter((t) => ['Appearance', 'Identity', 'Creator information', 'Visibility'].includes(t ?? ''))).toEqual([
      'Appearance',
      'Identity',
      'Creator information',
      'Visibility',
    ])
    expect(screen.getByTestId('edit-creator-link').getAttribute('href')).toBe('/app/settings/sharing')
    await settle()
    expect(screen.queryByRole('button', { name: 'Food' })).toBeNull()
  })

  it('with the switches off, interests and About you are still in Settings › Discover and interests', async () => {
    const { api } = makeApi({ features: {} })
    renderAt('/app/settings', api)
    const list = await screen.findByTestId('settings-list')
    expect(within(list).getByRole('link', { name: /Discover and interests/ }).getAttribute('href')).toBe('/app/settings/discover')
    cleanup()
    renderAt('/app/settings/discover', api)
    fireEvent.click(await screen.findByTestId('discover-settings-edit-interests'))
    expect(await screen.findByRole('form', { name: 'Your interests' })).toBeTruthy()
    expect(await screen.findByRole('button', { name: 'Food' })).toBeTruthy()
    cleanup()
    renderAt('/app/profile?edit=1', api)
    expect(await screen.findByLabelText('Short bio')).toBeTruthy()
    expect(within(screen.getByTestId('edit-creator')).getByText(/Creator information can be added here once creator profiles open/)).toBeTruthy()
  })

  it("the prompts read only the member's own answers: myFocus and myCreatorProfile, and save only through setIntroduction", async () => {
    const used = new Set<string>()
    const calls: Call[] = []
    const inner = fakePrefs(calls)
    const prefs = new Proxy(inner, {
      get(t, k: string) {
        const v = (t as unknown as Record<string, unknown>)[k]
        if (typeof v === 'function') used.add(k)
        return v
      },
    }) as MemberPreferencesApi
    const { api } = makeApi({ features: ALL_ON, prefs, calls })
    renderAt('/app/new', api)
    const intent = await screen.findByTestId('intent-prompt')
    fireEvent.click(within(intent).getByRole('button', { name: 'Create and share' }))
    fireEvent.click(within(intent).getByRole('button', { name: 'Save' }))
    await screen.findByTestId('intent-saved')
    for (let v = 1; v <= 3; v++) {
      cleanup()
      renderAt('/app/discover', api)
      await screen.findByRole('heading', { name: 'Discover', level: 1 })
      await settle()
    }
    // Discover's own Tune For you read happened (nothing chosen yet), through the member's own focus.
    expect(await screen.findByTestId('tune-discover')).toBeTruthy()
    // The member's own store only: never another member's creator profile, nothing written but their own answer.
    // (The taxonomy is the published list of labels, the same for everyone, read elsewhere on these pages.)
    expect([...used].filter((k) => k !== 'taxonomy').sort()).toEqual(['myCreatorProfile', 'myFocus', 'setIntroduction'])
    expect(names(calls)).toEqual(['setIntroduction'])
    // And in the source: no database call of its own, only these member-scoped calls of the preferences API.
    const src = readFileSync(join(__dirname, 'progressive.tsx'), 'utf8')
    // (Types only from the focus api module; never its functions, a client of its own, or another member's profile.)
    expect(src).not.toMatch(/\.rpc\(|supabase|getSupabase|\bcreatorProfile\(|\.from\(/)
    expect(src).not.toMatch(/^import (?!type )[^\n]*api\/focus['"]/m)
    const methods = new Set([...src.matchAll(/\bprefs\.(\w+)\(/g)].map((m) => m[1]))
    expect([...methods].sort()).toEqual(['myCreatorProfile', 'myFocus', 'setIntroduction'])
  })
})

describe('founder follow-up: first run order on member Production (switches on), completion across devices, and what it shows straight away', () => {
  const freshDevice = () => {
    window.localStorage.clear()
    // Only the unrelated first-visit guides; nothing about the welcome screens or first run.
    for (const k of [`splitpost.tour.${ME.id}`, `splitpost.welcome.${ME.id}`]) window.localStorage.setItem(k, 'seen')
    window.localStorage.setItem(`splitpost.first-steps.${ME.id}`, 'hidden')
  }
  const mount = (api: AppApi, path = '/app') =>
    render(
      <AuthProvider client={auth}>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path="/app/*" element={<MemberRoutes api={api} />} />
          </Routes>
        </MemoryRouter>
      </AuthProvider>,
    )
  /** jsdom decodes no images and has no canvas: a stand-in photo and a stand-in JPEG encoder for the cropper. */
  function stubPhotoDecoding() {
    class FakeImage {
      onload: (() => void) | null = null
      onerror: (() => void) | null = null
      naturalWidth = 900
      naturalHeight = 600
      width = 900
      height = 600
      set src(_: string) {
        setTimeout(() => this.onload?.(), 0)
      }
    }
    vi.stubGlobal('Image', FakeImage)
    const createObjectURL = URL.createObjectURL
    const revokeObjectURL = URL.revokeObjectURL
    URL.createObjectURL = () => 'blob:photo'
    URL.revokeObjectURL = () => {}
    const getContext = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => ({ fillRect() {}, drawImage() {}, fillStyle: '' }) as never)
    const toBlob = vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (cb: BlobCallback) {
      cb(new Blob(['jpeg'], { type: 'image/jpeg' }))
    })
    return () => {
      vi.unstubAllGlobals()
      URL.createObjectURL = createObjectURL
      URL.revokeObjectURL = revokeObjectURL
      getContext.mockRestore()
      toBlob.mockRestore()
    }
  }

  it('a new member goes: welcome screens, Name, Intention, Interests, Aspirations, Creator information (Create and share), the photo, then Discover; the new picture and the creator information show at once', async () => {
    freshDevice()
    const restore = stubPhotoDecoding()
    try {
      const calls: Call[] = []
      const own: Post = { id: 'p1', author: ME, body: 'My first recipe card.', createdAt: ago(1), likeCount: 0, commentCount: 0, likedByMe: false, authorInMyClique: false, isMine: true, media: null }
      const { api } = makeApi({ features: ALL_ON, onboarded: false, named: false, calls, extra: { memberPosts: async () => [own] } })
      mount(api)
      const order: string[] = []
      // 1. The four welcome screens.
      const region = await screen.findByTestId('welcome-screens')
      order.push('welcome')
      for (let i = 0; i < 3; i++) fireEvent.click(within(region).getByRole('button', { name: 'Next' }))
      fireEvent.click(within(region).getByRole('button', { name: "Let's get started" }))
      // 2. Name.
      expect(await screen.findByText('Step 1: Your name')).toBeTruthy()
      order.push('name')
      fireEvent.change(screen.getByLabelText('Username'), { target: { value: 'ada' } })
      fireEvent.change(screen.getByLabelText('Display name'), { target: { value: 'Ada Okafor' } })
      press('Continue')
      // 3. Intention.
      await screen.findByTestId('first-run-intention')
      expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('What brings you to Splitpost?')
      order.push(progressText()!)
      press('Create and share')
      press('Continue')
      // 4. Interests.
      await screen.findByTestId('first-run-interests')
      expect(screen.getByRole('heading', { name: 'What are you into?' })).toBeTruthy()
      order.push(progressText()!)
      fireEvent.click(await screen.findByRole('button', { name: 'Food' }))
      press('Continue')
      // 5. Aspirations (optional).
      await screen.findByTestId('first-run-aspirations')
      expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('What matters to you right now?')
      order.push(progressText()!)
      fireEvent.click(screen.getByTestId('first-run-skip'))
      // 6. Creator information (Create and share only).
      await screen.findByTestId('first-run-creator')
      order.push(progressText()!)
      fireEvent.click(await screen.findByRole('button', { name: 'Teach and educate' }))
      press('Everyday life')
      press('Continue')
      // 7. The optional photo, chosen and saved here.
      const step = await screen.findByTestId('first-run-photo')
      expect(within(step).getByRole('heading', { level: 1 }).textContent).toBe("Let's put a face to your name.")
      order.push(progressText()!)
      fireEvent.click(within(step).getByTestId('photo-add'))
      const editor = within(await screen.findByTestId('avatar-editor'))
      fireEvent.change(editor.getByTestId('avatar-file'), { target: { files: [new File(['jpeg'], 'me.jpg', { type: 'image/jpeg' })] } })
      fireEvent.click(await editor.findByRole('button', { name: 'Save profile picture' }))
      // 8. Discover.
      expect(await screen.findByRole('heading', { name: 'Discover', level: 1 })).toBeTruthy()
      order.push('Discover')
      expect(order).toEqual([
        'welcome',
        'name',
        // The total grows by one once "Create and share" is chosen (What you share is asked only then).
        'Step 2 of 5: What brings you',
        'Step 3 of 6: Your interests',
        'Step 4 of 6: What matters',
        'Step 5 of 6: What you share',
        'Step 6 of 6: Profile picture',
        'Discover',
      ])
      expect(names(calls)).toEqual(expect.arrayContaining(['saveProfile', 'setIntroduction', 'saveDetails', 'saveCreatorProfile', 'uploadAvatar']))
      expect(names(calls).indexOf('uploadAvatar')).toBeGreaterThan(names(calls).indexOf('saveCreatorProfile'))
      expect(window.localStorage.getItem(`splitpost.first-run.${ME.id}`)).toBeNull()

      // Without signing out or reloading: the picture is on the profile, its post card and the composer.
      fireEvent.click(screen.getAllByRole('link', { name: 'Profile' })[0])
      const header = await screen.findByTestId('profile-picture')
      await waitFor(() => expect(header.querySelector('img[src="https://pics.test/ada-new.jpg"]')).toBeTruthy())
      const card = await screen.findByTestId('post')
      await waitFor(() => expect(card.querySelector('img[src="https://pics.test/ada-new.jpg"]')).toBeTruthy())
      expect(screen.queryByTestId('profile-add-picture')).toBeNull()
      // Creator information is private until the creator shows it (What you share, "Show on my profile"): nothing yet.
      expect(screen.queryByTestId('profile-topics')).toBeNull()
      expect(screen.queryByTestId('profile-more-about')).toBeNull()
      fireEvent.click(screen.getAllByRole('link', { name: 'Create' })[0])
      await waitFor(() => expect(document.querySelector('main img[src="https://pics.test/ada-new.jpg"]')).toBeTruthy())

      // Shown from What you share (the existing switches), it is on the profile at once.
      fireEvent.click(screen.getAllByRole('link', { name: 'Profile' })[0])
      fireEvent.click(await screen.findByRole('link', { name: 'Edit profile' }))
      fireEvent.click(await screen.findByTestId('edit-creator-link'))
      fireEvent.click(await screen.findByTestId('share-subjects-show'))
      await waitFor(() => expect(calls).toContainEqual(['saveCreatorProfile', { visibility: { subjects: true } }]))
      await waitFor(() => expect((screen.getByTestId('share-kinds-show') as HTMLInputElement).disabled).toBe(false))
      fireEvent.click(screen.getByTestId('share-kinds-show'))
      await waitFor(() => expect(calls).toContainEqual(['saveCreatorProfile', { visibility: { purposes: true } }]))
      fireEvent.click(screen.getAllByRole('link', { name: 'Profile' })[0])
      expect(within(await screen.findByTestId('profile-topics')).getByText('Food & cooking')).toBeTruthy()
      fireEvent.click(within(screen.getByTestId('profile-more-about')).getByRole('button', { name: 'More about me' }))
      expect(within(screen.getByTestId('profile-more-about-panel')).getByText('Teach and educate')).toBeTruthy()
    } finally {
      restore()
    }
  })

  it('a member whose first run is complete (server: named and onboarded) never sees the welcome screens or a first-run step on a new device', async () => {
    freshDevice()
    const { api } = makeApi({ features: ALL_ON, onboarded: true })
    mount(api)
    expect(await screen.findByRole('heading', { name: 'Home' })).toBeTruthy()
    await settle()
    for (const t of ['welcome-screens', 'first-run-intention', 'first-run-interests', 'first-run-aspirations', 'first-run-creator', 'first-run-photo']) expect(screen.queryByTestId(t)).toBeNull()
    expect(window.localStorage.getItem(`splitpost.welcome-screens.${ME.id}`)).toBeNull()
  })

  it('a member who saved their name on another device is not shown the welcome screens again; first run resumes at its next step', async () => {
    freshDevice()
    const { api } = makeApi({ features: ALL_ON, onboarded: false })
    mount(api)
    expect(await screen.findByTestId('first-run-intention')).toBeTruthy()
    expect(screen.queryByTestId('welcome-screens')).toBeNull()
  })

  it('an optional step left on this device is not shown again once it is done on another: a picture added elsewhere skips the photo step', async () => {
    freshDevice()
    window.localStorage.setItem(`splitpost.first-run.${ME.id}`, 'photo')
    const { api } = makeApi({ features: ALL_ON, onboarded: true, picture: 'https://pics.test/elsewhere.jpg' })
    mount(api)
    expect(await screen.findByRole('heading', { name: 'Discover', level: 1 })).toBeTruthy()
    expect(screen.queryByTestId('first-run-photo')).toBeNull()
    expect(window.localStorage.getItem(`splitpost.first-run.${ME.id}`)).toBeNull()
  })
})

vi.setConfig({ testTimeout: 15000 })
