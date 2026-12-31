// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import { AuthProvider } from '../../auth/AuthProvider'
import { PublicRoutes } from '../PublicApp'
import { resolveEntry } from '../../entry'
import { MEMBER_POLICY_DOCUMENTS, policyHeader, publishable } from './registry'
import { APPROVED_MEMBER_POLICIES, POLICY_TEXT_FILES, approvedPolicies, approvedPolicy, completePolicySet, type ApprovedPolicy } from './approved'
import { PolicyPage } from './PolicyPage'
import { PolicyText } from './PolicyText'
import {
  POLICIES_PUBLISHED,
  POLICY_ACCEPTANCE_WORDING,
  RegisterPage,
  policyAcceptance,
  registrationPolicies,
  registrationProblem,
} from '../auth/RegisterPage'

const CODE = '0123456789abcdef'
// An interim text as the docs/policies files will carry it, label included.
const text = (title: string, version = '1.0-interim', date = '2026-12-01') =>
  `> **Interim Early Access Policy. Not legally reviewed.**\n\n# Splitpost ${title}\n\nVersion: ${version} | Effective date: ${date}\n\n## 1. Your account\n\n* One account per person.\n* You are 18 or older.\n`
const FIXTURE_TEXTS = Object.fromEntries(MEMBER_POLICY_DOCUMENTS.map((d) => [`/${d.file}`, text(d.title)]))
const fixturePolicies = () => approvedPolicies(FIXTURE_TEXTS)
// SP-PRODUCT-004A: the effective date of Rewards Rules 1.5-interim and Member Privacy Notice 1.4-interim, set at the
// release sitting, in the same change as their two headers and Privacy Notice section 11 (docs/policies/PUBLISHING.md).
// While the texts say "[to be set on publication]" they are not publishable, so this build publishes nothing and the
// tests below fail on purpose: such a build must never merge.
const SP004A_EFFECTIVE_DATE = 'December 17, 2026'
// Member Privacy Notice 1.9-interim (test ads for real businesses, on Discover and in videos), wording approved by the
// founder and effective December 31, 2026; Rewards Rules stay at 1.5-interim. (1.8-interim, test ads: December 30, 2026.)
const PRIVACY_19_EFFECTIVE_DATE = 'December 31, 2026'
// The real files, read the way the app reads them once published.
const REAL_TEXTS = import.meta.glob(
  ['/docs/policies/interim-1.0/TERMS-OF-SERVICE.md', '/docs/policies/interim-1.0/MEMBER-PRIVACY-NOTICE.md', '/docs/policies/interim-1.0/COMMUNITY-STANDARDS.md', '/docs/policies/interim-1.0/REWARDS-RULES.md'],
  { query: '?raw', import: 'default', eager: true },
) as Record<string, string>

beforeEach(() => {
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo
  try {
    window.localStorage.clear()
  } catch {
    // ignore
  }
})
afterEach(cleanup)

function makeClient() {
  return {
    auth: {
      getSession: vi.fn(async () => ({ data: { session: null }, error: null })),
      onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })),
      signUp: vi.fn(async () => ({ data: {}, error: null })),
    },
    from: vi.fn(),
    rpc: vi.fn(async () => ({ data: null, error: null })),
  }
}
type Fake = ReturnType<typeof makeClient>

function renderRegister(client: Fake, props: Parameters<typeof RegisterPage>[0]) {
  return render(
    <AuthProvider client={client as unknown as SupabaseClient}>
      <MemoryRouter initialEntries={[`/register/${CODE}`]}>
        <Routes>
          <Route path="register/:code?" element={<RegisterPage {...props} />} />
        </Routes>
      </MemoryRouter>
    </AuthProvider>,
  )
}
function fill(accept: boolean | null) {
  fireEvent.change(screen.getByLabelText('Email address'), { target: { value: 'new@example.test' } })
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'a-long-password-1' } })
  fireEvent.change(screen.getByLabelText('Your name'), { target: { value: 'New Member' } })
  fireEvent.click(screen.getByLabelText('I confirm that I am at least 18 years old and have reached the age of majority where I live.'))
  if (accept) fireEvent.click(screen.getByLabelText(/I have read and agree to the Terms of Service/))
  fireEvent.click(screen.getByRole('button', { name: 'Create account' }))
}

describe('member policies: published by a reviewed PR once the founder approved the interim texts', () => {
  it('this build publishes the four interim texts: Terms 1.1-interim, Privacy Notice 1.9-interim, Community Standards 1.0-interim and Rewards Rules 1.5-interim (Privacy 1.9: real businesses, Discover and videos)', () => {
    expect(POLICIES_PUBLISHED).toBe(true)
    expect(registrationPolicies()?.map((p) => p.key)).toEqual(['terms', 'privacy', 'standards', 'rewards'])
    expect(APPROVED_MEMBER_POLICIES.map((p) => [p.key, p.version, p.effectiveDate])).toEqual([
      ['terms', '1.1-interim', 'December 8, 2026'],
      ['privacy', '1.9-interim', PRIVACY_19_EFFECTIVE_DATE],
      ['standards', '1.0-interim', 'November 29, 2026'],
      ['rewards', '1.5-interim', SP004A_EFFECTIVE_DATE],
    ])
    expect(POLICY_TEXT_FILES).toHaveLength(4)
    // Each keeps its interim label, shown as written.
    for (const p of APPROVED_MEMBER_POLICIES) expect(p.text, p.key).toMatch(/Not reviewed by legal counsel|Not legally reviewed/i)
  })

  it('the app reads the four interim files in docs/policies/interim-1.0 (once they are merged)', () => {
    for (const k of Object.keys(REAL_TEXTS)) expect(MEMBER_POLICY_DOCUMENTS.map((d) => `/${d.file}`), k).toContain(k)
    for (const d of MEMBER_POLICY_DOCUMENTS)
      if (REAL_TEXTS[`/${d.file}`] !== undefined) expect(readFileSync(d.file, 'utf8'), d.file).toBe(REAL_TEXTS[`/${d.file}`])
  })

  it('GUARD: publishing is refused while any of the four files is missing or still says FOUNDER TO CONFIRM', () => {
    const unconfirmed = MEMBER_POLICY_DOCUMENTS.filter((d) => /FOUNDER TO CONFIRM/i.test(REAL_TEXTS[`/${d.file}`] ?? ''))
    const missing = MEMBER_POLICY_DOCUMENTS.filter((d) => REAL_TEXTS[`/${d.file}`] === undefined)
    if (POLICIES_PUBLISHED) {
      expect(missing.map((d) => d.file), 'POLICIES_PUBLISHED is true but a policy file is missing').toEqual([])
      expect(unconfirmed.map((d) => d.file), 'POLICIES_PUBLISHED is true but a file still says FOUNDER TO CONFIRM').toEqual([])
    }
    // Once the founder fills them, each interim file is publishable as written, with the version it states.
    const filled = Object.fromEntries(
      Object.entries(REAL_TEXTS).map(([k, t]) => [k, t.replace(/\[FOUNDER TO CONFIRM: effective date\]/gi, '2026-12-15').replace(/\[FOUNDER TO CONFIRM:[^\]]*\]/gi, 'Confirmed').replace(/\[to be set on publication\]/gi, 'December 31, 2026')]),
    )
    for (const d of MEMBER_POLICY_DOCUMENTS)
      if (filled[`/${d.file}`] !== undefined) expect(approvedPolicy(d, filled)?.version, d.file).toMatch(d.key === 'rewards' ? /^1\.5/ : d.key === 'privacy' ? /^1\.9/ : d.key === 'terms' ? /^1\.1/ : /^1\.0/)
    // And the app itself never shows a text with one, even with the switch on.
    for (const d of unconfirmed) expect(approvedPolicy(d, REAL_TEXTS), d.file).toBeNull()
    expect(publishable(`${text('Terms')}\nOperator: [FOUNDER TO CONFIRM: legal entity name]\n`)).toBe(false)
    expect(publishable(text('Terms', '1.0-interim', '[FOUNDER TO CONFIRM: effective date]'))).toBe(false)
  })

  it('publishing needs all four texts publishable: the flag alone never opens registration', () => {
    // Whatever the files hold now, each is shown only if publishable, and all four are needed.
    const real = approvedPolicies(REAL_TEXTS)
    for (const d of MEMBER_POLICY_DOCUMENTS) expect(approvedPolicy(d, REAL_TEXTS) !== null, d.file).toBe(publishable(REAL_TEXTS[`/${d.file}`]))
    if (POLICIES_PUBLISHED) expect(completePolicySet(real), 'POLICIES_PUBLISHED is true but not every document in docs/policies is publishable').not.toBeNull()
    expect(registrationPolicies(true, completePolicySet(fixturePolicies().slice(0, 3)))).toBeNull()
    expect(registrationPolicies(false, fixturePolicies())).toBeNull()
    expect(registrationPolicies(true, fixturePolicies())?.map((p) => p.key)).toEqual(['terms', 'privacy', 'standards', 'rewards'])
  })

  it('takes the version and date from the text itself (1.0-interim included); a draft, a 0.x version or a placeholder is never publishable', () => {
    expect(policyHeader(text('Terms'))).toEqual({ version: '1.0-interim', effectiveDate: '2026-12-01' })
    expect(policyHeader(text('Terms', '1.0', 'January 15, 2027'))).toEqual({ version: '1.0', effectiveDate: 'January 15, 2027' })
    expect(policyHeader('**Version:** 1.1 | **Effective date:** 2027-03-01')).toEqual({ version: '1.1', effectiveDate: '2027-03-01' })
    // The v0.1 drafts' own header.
    expect(publishable('Version: 0.1 (draft) | Effective date: [Effective date] | Operator: [Legal entity name]')).toBe(false)
    expect(publishable(text('Terms', '0.2'))).toBe(false)
    expect(publishable(text('Terms').replace('1.0-interim', '1.0 (draft)'))).toBe(false)
    expect(publishable(text('Terms').replace('| Effective date: 2026-12-01', ''))).toBe(false)
    for (const marker of ['[Legal entity name]', '[Registered address]', '[parameter: pool share]', '[Retention period: logs]'])
      expect(publishable(`${text('Terms')}\nOperator: ${marker}\n`), marker).toBe(false)
    // A label such as "Not legally reviewed" is part of the text, shown as written.
    expect(publishable(text('Terms'))).toBe(true)
    expect(approvedPolicies({})).toEqual([])
  })
})

describe('what publishing changes', () => {
  it('each policy address is served on the member app address and shows its document', async () => {
    for (const d of MEMBER_POLICY_DOCUMENTS) {
      expect(resolveEntry({ hostname: 'app.splitpost.ca', pathname: d.path, search: '', hash: '' }), d.path).toEqual({ kind: 'member' })
      render(
        <AuthProvider client={makeClient() as unknown as SupabaseClient}>
          <MemoryRouter initialEntries={[d.path]}>
            <PublicRoutes />
          </MemoryRouter>
        </AuthProvider>,
      )
      expect(await screen.findByTestId(`policy-${d.key}`), d.path).toBeTruthy()
      expect(screen.getByRole('heading', { level: 1 }).textContent, d.path).toContain(d.title)
      cleanup()
    }
  })

  it('the default registration form lists the four documents, requires acceptance and records the versions', async () => {
    const client = makeClient()
    renderRegister(client, {})
    await screen.findByTestId('register-form')
    expect(screen.queryByTestId('policies-pending')).toBeNull()
    expect(screen.getByTestId('policies')).toBeTruthy()
    fill(true)
    await screen.findByText(/Check your email/)
    const data = (client.auth.signUp.mock.calls[0] as unknown as [{ options: { data: Record<string, unknown> } }])[0].options.data
    expect(data).toEqual({
      registration_code: CODE,
      adult_attested: true,
      display_name: 'New Member',
      policies_accepted: { wording: 'policies-v1', terms: '1.1-interim', privacy: '1.9-interim', standards: '1.0-interim', rewards: '1.5-interim' },
    })
  })

  it('a closed registration still shows no form', async () => {
    renderRegister(makeClient(), { open: false })
    expect(await screen.findByText("Splitpost isn't open to new members yet")).toBeTruthy()
  })

  it('the public site build still links to no member document (the member app footer and registration do)', async () => {
    render(
      <AuthProvider client={makeClient() as unknown as SupabaseClient}>
        <MemoryRouter initialEntries={['/sign-in']}>
          <PublicRoutes />
        </MemoryRouter>
      </AuthProvider>,
    )
    await screen.findByRole('heading', { level: 1 })
    const hrefs = [...document.querySelectorAll('a')].map((a) => a.getAttribute('href'))
    for (const d of MEMBER_POLICY_DOCUMENTS) expect(hrefs, d.path).not.toContain(d.path)
  })
})

describe('once published (with approved texts supplied in the test)', () => {
  it('registration links each document with its version and requires acceptance', async () => {
    const client = makeClient()
    renderRegister(client, { open: true, policies: fixturePolicies() })
    await screen.findByTestId('register-form')
    const box = within(screen.getByTestId('policies'))
    for (const d of MEMBER_POLICY_DOCUMENTS) {
      const link = box.getByRole('link', { name: d.title })
      expect(link.getAttribute('href')).toBe(d.path)
      expect(link.closest('li')?.textContent).toBe(`${d.title} (version 1.0-interim)`)
    }
    expect(screen.queryByTestId('policies-pending')).toBeNull()
    fill(false)
    expect(await screen.findByText('Please read and accept the Splitpost terms and policies to continue.')).toBeTruthy()
    expect(client.auth.signUp).not.toHaveBeenCalled()
  })

  it('records the accepted versions and the wording in the sign-up, beside the 18+ confirmation', async () => {
    const client = makeClient()
    renderRegister(client, { open: true, policies: fixturePolicies() })
    await screen.findByTestId('register-form')
    fill(true)
    await screen.findByText(/Check your email/)
    const data = (client.auth.signUp.mock.calls[0] as unknown as [{ options: { data: Record<string, unknown> } }])[0].options.data
    expect(data).toEqual({
      registration_code: CODE,
      adult_attested: true,
      display_name: 'New Member',
      policies_accepted: { wording: POLICY_ACCEPTANCE_WORDING, terms: '1.0-interim', privacy: '1.0-interim', standards: '1.0-interim', rewards: '1.0-interim' },
    })
    expect(policyAcceptance(fixturePolicies())).toEqual(data.policies_accepted)
  })

  it('explains the server refusing a sign-up without the current versions', () => {
    expect(registrationProblem('Registration needs your acceptance of the current Splitpost terms and policies.')).toMatch(/accept the current Splitpost terms and policies/)
  })

  it('a published document gets its page: its own title, its version and date, and its text as written, label included', () => {
    const p = fixturePolicies()[0] as ApprovedPolicy
    render(
      <MemoryRouter>
        <PolicyPage policy={p} backTo="/app" />
      </MemoryRouter>,
    )
    const page = screen.getByTestId('policy-terms')
    expect(within(page).getAllByRole('heading', { level: 1 }).map((h) => h.textContent)).toEqual(['Splitpost Terms of Service'])
    expect(page.textContent).toContain('Version 1.0-interim, effective 2026-12-01')
    expect(page.querySelector('blockquote')?.textContent).toBe('Interim Early Access Policy. Not legally reviewed.')
    expect(within(page).getByRole('heading', { level: 2 }).textContent).toBe('1. Your account')
    expect(within(page).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['One account per person.', 'You are 18 or older.'])
  })
})

describe('policy text rendering', () => {
  it('renders tables, quotes and emphasis, and keeps only safe links', () => {
    render(
      <PolicyText
        markdown={
          '| Item | Value |\n|---|---|\n| Points | **simulated** |\n\n> A *quoted* note.\n\nSee [privacy](/member-privacy), [mail](mailto:privacy@splitpost.ca), [bad](javascript:void0) and [ext](http://example.test).\n\n1. First\n2. Second\n'
        }
      />,
    )
    const box = screen.getByTestId('policy-text')
    expect(box.querySelector('table td strong')?.textContent).toBe('simulated')
    expect(box.querySelector('blockquote em')?.textContent).toBe('quoted')
    expect([...box.querySelectorAll('a')].map((a) => a.getAttribute('href'))).toEqual(['/member-privacy', 'mailto:privacy@splitpost.ca'])
    expect(box.textContent).toContain('bad and ext')
    expect(box.querySelectorAll('ol li').length).toBe(2)
    expect(box.querySelector('script')).toBeNull()
  })
})
