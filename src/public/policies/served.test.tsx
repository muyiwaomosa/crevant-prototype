// @vitest-environment jsdom
// SP-ACT-001 R1.9: the permanent policy safeguard (founder decision D13). The app offers whichever version the
// database requires, so the deploy of a new text and the requirement can happen in either order:
//   * deploy before the requirement: the new build still offers the earlier version while it is required;
//   * requirement before the deploy: the old build asks for a reload instead of offering a sign-up or an
//     acceptance the database would refuse; once the new build is live it offers the required version.
// Nothing is ever accepted on anyone's behalf: the versions sent are exactly the versions shown.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import { AuthProvider } from '../../auth/AuthProvider'
import { RegisterPage } from '../auth/RegisterPage'
import { MEMBER_POLICY_DOCUMENTS, publishable } from './registry'
import { APPROVED_MEMBER_POLICIES, approvedPolicies } from './approved'
import { PolicyVersionPage } from './PolicyPage'
import { POLICY_REVIEW_BUILD } from '../../build-flags'
import {
  ARCHIVED_POLICY_TEXTS,
  REVIEW_POLICY_TEXTS,
  reviewPolicy,
  reviewPolicyFile,
  POLICY_RELOAD_MESSAGE,
  POLICY_UPDATED_MESSAGE,
  archivedPolicy,
  archivedPolicyFile,
  offerPolicies,
  offeredVersions,
  policyVersionPath,
  servedPolicy,
} from './served'
import { requiredPolicyVersions, toRequiredVersions } from './required'
// @ts-expect-error: a plain Node script (the CI check), without type declarations.
import { bundled } from '../../../scripts/check-policy-versions.mjs'

const CODE = '0123456789abcdef'
const text = (title: string, version: string) =>
  `> **Interim Early Access Policy. Not legally reviewed.**\n\n# Splitpost ${title}\n\nVersion: ${version} | Effective date: 2026-12-01\n\n## 1. Your account\n\n* One account per person.\n`
const doc = (key: string) => MEMBER_POLICY_DOCUMENTS.find((d) => d.key === key)!
const OLD = { terms: '1.0-interim', privacy: '1.2-interim', standards: '1.0-interim', rewards: '1.3-interim' }
const NEW = { ...OLD, rewards: '1.4-interim' }
const NEWER = { ...OLD, rewards: '1.5-interim' }
// A build's own texts at the given versions.
const build = (v: Record<string, string>) => approvedPolicies(Object.fromEntries(MEMBER_POLICY_DOCUMENTS.map((d) => [`/${d.file}`, text(d.title, v[d.key])])))
// A build's archive: earlier published texts at the given versions of one document.
const archive = (key: string, ...versions: string[]) =>
  Object.fromEntries(versions.map((v) => [`/${archivedPolicyFile(doc(key), v)}`, async () => text(doc(key).title, v)]))
const OLD_BUILD = build(OLD)
const NEW_BUILD = build(NEW)
const NEW_ARCHIVE = archive('rewards', '1.3-interim')

beforeEach(() => {
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo
  try {
    window.localStorage.clear()
    window.sessionStorage.clear()
  } catch {
    // ignore
  }
})
afterEach(cleanup)

describe('which version is offered (served.ts)', () => {
  it('nothing required: the published texts, as before', async () => {
    expect(await offerPolicies(null, NEW_BUILD, NEW_ARCHIVE)).toEqual({ state: 'offer', policies: NEW_BUILD })
  })

  it('deploy before the requirement: the new build offers the earlier version, from its archive, while it is required', async () => {
    const o = await offerPolicies(OLD, NEW_BUILD, NEW_ARCHIVE)
    expect(o.state).toBe('offer')
    if (o.state !== 'offer') return
    expect(offeredVersions(o.policies)).toEqual(OLD)
    const rewards = o.policies.find((p) => p.key === 'rewards')!
    expect(rewards.version).toBe('1.3-interim')
    expect(rewards.path).toBe('/rewards-rules/1.3-interim')
    expect(rewards.text).toContain('Version: 1.3-interim')
    // The other documents are the current texts, at their own addresses.
    expect(o.policies.filter((p) => p.key !== 'rewards')).toEqual(NEW_BUILD.filter((p) => p.key !== 'rewards'))
  })

  it('then the requirement moves: the same build offers the new version (the current text, even with the earlier one kept)', async () => {
    const o = await offerPolicies(NEW, NEW_BUILD, NEW_ARCHIVE)
    expect(o).toEqual({ state: 'offer', policies: NEW_BUILD })
  })

  it('requirement before the deploy: the old build carries no 1.4-interim, so it offers nothing and asks for a reload', async () => {
    expect(await offerPolicies(NEW, OLD_BUILD, {})).toEqual({ state: 'reload', missing: ['rewards'] })
    // A version no build has published yet, likewise.
    expect(await offerPolicies(NEWER, NEW_BUILD, NEW_ARCHIVE)).toEqual({ state: 'reload', missing: ['rewards'] })
  })

  it('then the new build is deployed: it offers the required version', async () => {
    expect(await offerPolicies(NEW, NEW_BUILD, NEW_ARCHIVE)).toEqual({ state: 'offer', policies: NEW_BUILD })
  })

  it('an archived text is served only if its own header states that version and it is publishable', async () => {
    const wrong = { [`/${archivedPolicyFile(doc('rewards'), '1.3-interim')}`]: async () => text('Rewards Rules', '1.2-interim') }
    expect(await offerPolicies(OLD, NEW_BUILD, wrong)).toEqual({ state: 'reload', missing: ['rewards'] })
    const draft = { [`/${archivedPolicyFile(doc('rewards'), '1.3-interim')}`]: async () => text('Rewards Rules', '1.3-interim') + '\nFOUNDER TO CONFIRM\n' }
    expect(await offerPolicies(OLD, NEW_BUILD, draft)).toEqual({ state: 'reload', missing: ['rewards'] })
    const failing = { [`/${archivedPolicyFile(doc('rewards'), '1.3-interim')}`]: async () => Promise.reject(new Error('chunk failed')) }
    expect(await offerPolicies(OLD, NEW_BUILD, failing)).toEqual({ state: 'reload', missing: ['rewards'] })
    expect(archivedPolicy(doc('rewards'), '1.3-interim', 42)).toBeNull()
  })

  it('a required document the app does not know: nothing offered', async () => {
    expect(await offerPolicies({ ...NEW, cookies: '1.0' }, NEW_BUILD, NEW_ARCHIVE)).toEqual({ state: 'reload', missing: ['cookies'] })
  })

  it('an unpublished build offers nothing, as before', async () => {
    expect(await offerPolicies(NEW, null, NEW_ARCHIVE)).toEqual({ state: 'none' })
  })

  it('archive names and addresses', () => {
    expect(archivedPolicyFile(doc('privacy'), '1.1-interim')).toBe('docs/policies/interim-1.0/archive/MEMBER-PRIVACY-NOTICE-1.1-interim.md')
    expect(policyVersionPath(doc('terms'), '1.0-interim')).toBe('/terms/1.0-interim')
  })

  it("this build's own archive: every kept text is served for the version its file name states", async () => {
    const files = Object.keys(ARCHIVED_POLICY_TEXTS)
    expect(files.length).toBeGreaterThan(0)
    for (const f of files) {
      const prefix = (x: (typeof MEMBER_POLICY_DOCUMENTS)[number]) => `/${archivedPolicyFile(x, '')}`.slice(0, -'.md'.length)
      const d = MEMBER_POLICY_DOCUMENTS.find((x) => f.startsWith(prefix(x)))
      expect(d, f).toBeTruthy()
      const version = f.slice(prefix(d!).length, -'.md'.length)
      const p = await servedPolicy(d!, version)
      expect(p?.version, f).toBe(version)
      expect(publishable(p!.text), f).toBe(true)
    }
    // Rewards Rules 1.2-interim and Privacy Notice 1.1-interim, the texts before SP-UX-003, are among them.
    expect((await servedPolicy(doc('rewards'), '1.2-interim'))?.path).toBe('/rewards-rules/1.2-interim')
    expect((await servedPolicy(doc('privacy'), '1.1-interim'))?.path).toBe('/member-privacy/1.1-interim')
    // The CI check (scripts/check-policy-versions.mjs) reads the bundle exactly as the app serves it.
    const ci = bundled() as { versions: Record<string, Record<string, string>>; problems: string[] }
    expect(ci.problems).toEqual([])
    for (const d of MEMBER_POLICY_DOCUMENTS) {
      for (const version of Object.keys(ci.versions[d.key])) expect((await servedPolicy(d, version))?.version, `${d.key} ${version}`).toBe(version)
    }
    const served = Object.keys(ARCHIVED_POLICY_TEXTS).length + APPROVED_MEMBER_POLICIES.length
    expect(Object.values(ci.versions).reduce((n, v) => n + Object.keys(v).length, 0)).toBe(served)
    // The current version is served from the current text.
    const current = APPROVED_MEMBER_POLICIES.find((p) => p.key === 'rewards')!
    expect(await servedPolicy(doc('rewards'), current.version)).toBe(current)
  })
})

describe('reading the requirement (app_required_policies, 20270120000000)', () => {
  const client = (answer: { data: unknown; error: unknown }) => ({ rpc: vi.fn(async () => answer) }) as unknown as SupabaseClient
  it('a map of versions, or null while none are required', async () => {
    expect(await requiredPolicyVersions(client({ data: OLD, error: null }))).toEqual(OLD)
    expect(await requiredPolicyVersions(client({ data: null, error: null }))).toBeNull()
  })
  it('before the migration (function not found), on any error or an odd answer: unknown', async () => {
    const missing = { code: 'PGRST202', message: 'Could not find the function public.app_required_policies without parameters in the schema cache' }
    expect(await requiredPolicyVersions(client({ data: null, error: missing }))).toBe('unknown')
    expect(await requiredPolicyVersions(client({ data: null, error: { message: 'boom' } }))).toBe('unknown')
    expect(await requiredPolicyVersions(null)).toBe('unknown')
    expect(toRequiredVersions([])).toBe('unknown')
    expect(toRequiredVersions({ terms: 1 })).toBe('unknown')
    expect(toRequiredVersions({})).toBe('unknown')
  })
})

// The register page against a database whose requirement is given by `required` (a function, so a test can move it).
function makeClient(required: () => { data: unknown; error: unknown } | Promise<{ data: unknown; error: unknown }>) {
  return {
    auth: {
      getSession: vi.fn(async () => ({ data: { session: null }, error: null })),
      onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })),
      signUp: vi.fn(async () => ({ data: {}, error: null }) as { data: unknown; error: unknown }),
      resetPasswordForEmail: vi.fn(async () => ({ data: {}, error: null })),
    },
    from: vi.fn(),
    rpc: vi.fn(async (fn: string) => (fn === 'app_required_policies' ? required() : { data: fn === 'app_registration_link_status' ? 'ok' : null, error: null })),
  }
}
type Fake = ReturnType<typeof makeClient>
function renderRegister(client: Fake, policies = NEW_BUILD, archived = NEW_ARCHIVE) {
  return render(
    <AuthProvider client={client as unknown as SupabaseClient}>
      <MemoryRouter initialEntries={[`/register/${CODE}`]}>
        <Routes>
          <Route path="register/:code?" element={<RegisterPage open policies={policies} archived={archived} />} />
        </Routes>
      </MemoryRouter>
    </AuthProvider>,
  )
}
function fill(accept = true) {
  fireEvent.change(screen.getByLabelText('Email address'), { target: { value: 'new@example.test' } })
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'a-long-password-1' } })
  fireEvent.change(screen.getByLabelText('Your name'), { target: { value: 'New Member' } })
  fireEvent.click(screen.getByLabelText('I confirm that I am at least 18 years old and have reached the age of majority where I live.'))
  if (accept) fireEvent.click(screen.getByLabelText(/I have read and agree to the Terms of Service/))
}
const submit = () => fireEvent.click(screen.getByRole('button', { name: 'Create account' }))
const accepted = (client: Fake, call = 0) =>
  (client.auth.signUp.mock.calls[call] as unknown as [{ options: { data: { policies_accepted: Record<string, string> } } }])[0].options.data.policies_accepted
const shownVersions = () =>
  Object.fromEntries(
    within(screen.getByTestId('policies'))
      .getAllByRole('listitem')
      .map((li) => [MEMBER_POLICY_DOCUMENTS.find((d) => li.textContent?.startsWith(d.title))!.key, /\(version (.+)\)/.exec(li.textContent ?? '')![1]]),
  )
const POLICY_REFUSAL = { data: {}, error: { status: 403, message: 'Registration needs your acceptance of the current Splitpost terms and policies.' } }

describe('registration offers the required version', () => {
  it('deploy before the requirement: the new build shows and records the version still required, linked to that text', async () => {
    const client = makeClient(() => ({ data: OLD, error: null }))
    renderRegister(client)
    await waitFor(() => expect(within(screen.getByTestId('policies')).getByText('(version 1.3-interim)')).toBeTruthy())
    expect(shownVersions()).toEqual(OLD)
    expect(within(screen.getByTestId('policies')).getByRole('link', { name: 'Rewards Rules' }).getAttribute('href')).toBe('/rewards-rules/1.3-interim')
    expect(within(screen.getByTestId('policies')).getByRole('link', { name: 'Terms of Service' }).getAttribute('href')).toBe('/terms')
    fill()
    submit()
    await screen.findByText(/Check your email/)
    expect(accepted(client)).toEqual({ wording: 'policies-v1', ...OLD })
  })

  it('after the requirement moves, the same build shows and records the new version', async () => {
    const client = makeClient(() => ({ data: NEW, error: null }))
    renderRegister(client)
    await screen.findByTestId('register-form')
    await waitFor(() => expect(client.rpc).toHaveBeenCalledWith('app_required_policies'))
    fill()
    submit()
    await screen.findByText(/Check your email/)
    expect(accepted(client)).toEqual({ wording: 'policies-v1', ...NEW })
  })

  it('requirement before the deploy: the old build asks for a reload and offers no sign-up the hook would refuse', async () => {
    const client = makeClient(() => ({ data: NEW, error: null }))
    renderRegister(client, OLD_BUILD, {})
    const box = await screen.findByTestId('policies-reload')
    expect(box.textContent).toBe(POLICY_RELOAD_MESSAGE)
    expect(screen.queryByTestId('policies')).toBeNull()
    expect(screen.getByRole('button', { name: 'Create account' }).hasAttribute('disabled')).toBe(true)
    fireEvent.submit(screen.getByTestId('register-form'))
    expect(client.auth.signUp).not.toHaveBeenCalled()
  })

  it('then the new build is live: it shows and records the required version', async () => {
    const client = makeClient(() => ({ data: NEW, error: null }))
    renderRegister(client, NEW_BUILD, NEW_ARCHIVE)
    await waitFor(() => expect(client.rpc).toHaveBeenCalledWith('app_required_policies'))
    expect(screen.queryByTestId('policies-reload')).toBeNull()
    fill()
    submit()
    await screen.findByText(/Check your email/)
    expect(accepted(client)).toEqual({ wording: 'policies-v1', ...NEW })
  })

  it('before the migration (function not found): the published versions, exactly as before', async () => {
    const client = makeClient(() => ({ data: null, error: { code: 'PGRST202', message: 'Could not find the function public.app_required_policies without parameters' } }))
    renderRegister(client)
    await waitFor(() => expect(client.rpc).toHaveBeenCalledWith('app_required_policies'))
    expect(shownVersions()).toEqual(NEW)
    fill()
    submit()
    await screen.findByText(/Check your email/)
    expect(accepted(client)).toEqual({ wording: 'policies-v1', ...NEW })
  })

  it('submitted before the requirement was read, and it differs from what was shown: nothing is sent, the required versions are shown unaccepted', async () => {
    let answer: (v: { data: unknown; error: unknown }) => void = () => {}
    const pending = new Promise<{ data: unknown; error: unknown }>((r) => (answer = r))
    const client = makeClient(() => pending)
    renderRegister(client)
    await screen.findByTestId('register-form')
    // Shown while reading: the published versions.
    expect(shownVersions()).toEqual(NEW)
    fill()
    submit()
    answer({ data: OLD, error: null })
    expect(await screen.findByText(POLICY_UPDATED_MESSAGE)).toBeTruthy()
    expect(client.auth.signUp).not.toHaveBeenCalled()
    await waitFor(() => expect(shownVersions()).toEqual(OLD))
    expect((screen.getByLabelText(/I have read and agree to the Terms of Service/) as HTMLInputElement).checked).toBe(false)
    // Accepted again, explicitly: the versions now shown are the ones sent.
    fireEvent.click(screen.getByLabelText(/I have read and agree to the Terms of Service/))
    submit()
    await screen.findByText(/Check your email/)
    expect(accepted(client)).toEqual({ wording: 'policies-v1', ...OLD })
  })

  it('the requirement moves while the page is open: the refusal shows the new versions, unaccepted, then they are accepted explicitly', async () => {
    let now: Record<string, string> = OLD
    const client = makeClient(() => ({ data: now, error: null }))
    client.auth.signUp.mockResolvedValueOnce(POLICY_REFUSAL)
    renderRegister(client)
    await waitFor(() => expect(within(screen.getByTestId('policies')).getByText('(version 1.3-interim)')).toBeTruthy())
    now = NEW
    fill()
    submit()
    expect(await screen.findByText(POLICY_UPDATED_MESSAGE)).toBeTruthy()
    expect(accepted(client, 0)).toEqual({ wording: 'policies-v1', ...OLD })
    await waitFor(() => expect(shownVersions()).toEqual(NEW))
    expect((screen.getByLabelText(/I have read and agree to the Terms of Service/) as HTMLInputElement).checked).toBe(false)
    submit()
    expect(await screen.findByText('Please read and accept the Splitpost terms and policies to continue.')).toBeTruthy()
    expect(client.auth.signUp).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByLabelText(/I have read and agree to the Terms of Service/))
    submit()
    await screen.findByText(/Check your email/)
    expect(accepted(client, 1)).toEqual({ wording: 'policies-v1', ...NEW })
  })

  it('the requirement moves to a version this build lacks while the page is open: a reload is asked for', async () => {
    let now: Record<string, string> = NEW
    const client = makeClient(() => ({ data: now, error: null }))
    client.auth.signUp.mockResolvedValueOnce(POLICY_REFUSAL)
    renderRegister(client)
    await waitFor(() => expect(client.rpc).toHaveBeenCalledWith('app_required_policies'))
    now = NEWER
    fill()
    submit()
    expect(await screen.findByTestId('policies-reload')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Create account' }).hasAttribute('disabled')).toBe(true)
    expect(client.auth.signUp).toHaveBeenCalledTimes(1)
  })
})

describe('each version at its own address', () => {
  const at = (path: string, current = NEW_BUILD, archived = NEW_ARCHIVE) =>
    render(
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="rewards-rules/:version" element={<PolicyVersionPage doc={doc('rewards')} current={current} archived={archived} />} />
        </Routes>
      </MemoryRouter>,
    )
  it('an earlier version kept in the app is shown as written, with its version', async () => {
    at('/rewards-rules/1.3-interim')
    const page = await screen.findByTestId('policy-rewards')
    expect(page.textContent).toContain('Version 1.3-interim, effective 2026-12-01')
  })
  it('the current version too', async () => {
    at('/rewards-rules/1.4-interim')
    expect((await screen.findByTestId('policy-rewards')).textContent).toContain('Version 1.4-interim')
  })
  it('a version this build does not carry says so and links the document', async () => {
    at('/rewards-rules/1.5-interim')
    const page = await screen.findByTestId('policy-rewards-version-missing')
    expect(within(page).getByRole('link').getAttribute('href')).toBe('/rewards-rules')
    expect(screen.queryByTestId('policy-rewards')).toBeNull()
  })
})

// Staging review versions (scripts/policy-review.mjs; SP-PRODUCT-005 policy update): bundled only in a Staging build,
// offered only while the database requires exactly that version, never a current or archived text.
describe('Staging review versions (served.ts)', () => {
  const REVIEW = { ...NEW, privacy: '1.5-review', rewards: '1.6-review' }
  const review = (key: string, version: string, body = text(doc(key).title, version)) => ({ [`/${reviewPolicyFile(doc(key), version)}`]: async () => body })
  const STAGING = { ...review('privacy', '1.5-review'), ...review('rewards', '1.6-review') }

  it('this test build is not a Staging build: it carries no review text (as member Production)', () => {
    expect(POLICY_REVIEW_BUILD).toBe(false)
    expect(REVIEW_POLICY_TEXTS).toEqual({})
  })

  it('Staging requires a review version: a Staging build offers exactly it, from the review texts', async () => {
    const o = await offerPolicies(REVIEW, NEW_BUILD, NEW_ARCHIVE, STAGING)
    expect(o.state).toBe('offer')
    if (o.state !== 'offer') return
    expect(offeredVersions(o.policies)).toEqual(REVIEW)
    const privacy = o.policies.find((p) => p.key === 'privacy')!
    expect(privacy.path).toBe('/member-privacy/1.5-review')
    expect(privacy.text).toContain('Version: 1.5-review')
  })

  it('a build without review texts (member Production, the public site) asks for a reload and offers nothing', async () => {
    expect(await offerPolicies(REVIEW, NEW_BUILD, NEW_ARCHIVE)).toEqual({ state: 'reload', missing: ['privacy', 'rewards'] })
    expect(await offerPolicies(REVIEW, NEW_BUILD, NEW_ARCHIVE, {})).toEqual({ state: 'reload', missing: ['privacy', 'rewards'] })
  })

  it('while a published version is required, a Staging build still offers exactly that, never the review text', async () => {
    expect(await offerPolicies(NEW, NEW_BUILD, NEW_ARCHIVE, STAGING)).toEqual({ state: 'offer', policies: NEW_BUILD })
    expect(await offerPolicies(null, NEW_BUILD, NEW_ARCHIVE, STAGING)).toEqual({ state: 'offer', policies: NEW_BUILD })
    const o = await offerPolicies(OLD, NEW_BUILD, NEW_ARCHIVE, STAGING)
    expect(o.state === 'offer' && offeredVersions(o.policies)).toEqual(OLD)
  })

  it('a review version is never the public current text: a current file stating one is refused, so nothing is shown', () => {
    const texts = Object.fromEntries(MEMBER_POLICY_DOCUMENTS.map((d) => [`/${d.file}`, text(d.title, REVIEW[d.key as keyof typeof REVIEW])]))
    const set = approvedPolicies(texts)
    expect(set.map((p) => p.key)).toEqual(['terms', 'standards'])
    expect(set.some((p) => p.version.includes('review'))).toBe(false)
    // This build's own current texts are published versions.
    for (const p of APPROVED_MEMBER_POLICIES) expect(p.version).not.toMatch(/-review/)
  })

  it('a review version is never served from the archive, and a published version never from the review texts', async () => {
    const archived = { [`/${archivedPolicyFile(doc('privacy'), '1.5-review')}`]: async () => text('Member Privacy Notice', '1.5-review') }
    expect(await servedPolicy(doc('privacy'), '1.5-review', NEW_BUILD, archived, {})).toBeNull()
    expect(archivedPolicy(doc('privacy'), '1.5-review', text('Member Privacy Notice', '1.5-review'))).toBeNull()
    const misplaced = { [`/${reviewPolicyFile(doc('rewards'), '1.3-interim')}`]: async () => text('Rewards Rules', '1.3-interim') }
    expect(await servedPolicy(doc('rewards'), '1.3-interim', NEW_BUILD, {}, misplaced)).toBeNull()
    expect(reviewPolicy(doc('rewards'), '1.3-interim', text('Rewards Rules', '1.3-interim'))).toBeNull()
  })

  it('a review text is served only if its header states exactly that version and it is publishable (a draft mark or placeholder is not)', async () => {
    const wrong = review('privacy', '1.5-review', text('Member Privacy Notice', '1.6-review'))
    expect(await servedPolicy(doc('privacy'), '1.5-review', NEW_BUILD, {}, wrong)).toBeNull()
    const draft = review('privacy', '1.5-review', text('Member Privacy Notice', '1.5-review (DRAFT, not approved, Staging review only)'))
    expect(await servedPolicy(doc('privacy'), '1.5-review', NEW_BUILD, {}, draft)).toBeNull()
    const placeholder = review('privacy', '1.5-review', `${text('Member Privacy Notice', '1.5-review')}\n[FOUNDER TO CONFIRM: wording]\n`)
    expect(await servedPolicy(doc('privacy'), '1.5-review', NEW_BUILD, {}, placeholder)).toBeNull()
    const failing = { [`/${reviewPolicyFile(doc('privacy'), '1.5-review')}`]: async () => Promise.reject(new Error('chunk failed')) }
    expect(await servedPolicy(doc('privacy'), '1.5-review', NEW_BUILD, {}, failing)).toBeNull()
  })

  it('review names and addresses', () => {
    expect(reviewPolicyFile(doc('privacy'), '1.5-review')).toBe('docs/policies/interim-1.0/review/MEMBER-PRIVACY-NOTICE-1.5-review.md')
    expect(policyVersionPath(doc('privacy'), '1.5-review')).toBe('/member-privacy/1.5-review')
  })

  const at = (path: string, reviewTexts: Record<string, () => Promise<string>>) =>
    render(
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="member-privacy/:version" element={<PolicyVersionPage doc={doc('privacy')} current={NEW_BUILD} archived={NEW_ARCHIVE} review={reviewTexts} />} />
        </Routes>
      </MemoryRouter>,
    )

  it("a Staging build's version page shows the review text, labelled as a Staging review text", async () => {
    at('/member-privacy/1.5-review', STAGING)
    const page = await screen.findByTestId('policy-privacy')
    expect(page.textContent).toContain('Version 1.5-review')
    expect(within(page).getByTestId('policy-review-label').textContent).toBe('Staging review text. Not published.')
  })

  it("any other build's version page says the version isn't available", async () => {
    at('/member-privacy/1.5-review', {})
    await screen.findByTestId('policy-privacy-version-missing')
    expect(screen.queryByTestId('policy-privacy')).toBeNull()
  })

  it('a published version carries no review label', async () => {
    at('/member-privacy/1.2-interim', STAGING)
    expect((await screen.findByTestId('policy-privacy')).textContent).toContain('Version 1.2-interim')
    expect(screen.queryByTestId('policy-review-label')).toBeNull()
  })
})
