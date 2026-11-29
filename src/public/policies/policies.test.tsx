// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import { AuthProvider } from '../../auth/AuthProvider'
import { PublicRoutes } from '../PublicApp'
import { resolveEntry } from '../../entry'
import approvals from './approved-policies.json'
import { MEMBER_POLICY_DOCUMENTS, approvedPolicyPaths, looksLikeDraft, policyApproval } from './registry'
import { APPROVED_MEMBER_POLICIES, POLICY_TEXT_FILES, approvedPolicies, completePolicySet, type ApprovedPolicy } from './approved'
import { PolicyPage } from './PolicyPage'
import { PolicyText } from './PolicyText'
import {
  POLICIES_PUBLISHED,
  POLICY_ACCEPTANCE_WORDING,
  RegisterPage,
  policyAcceptance,
  registrationOpenHere,
  registrationPolicies,
  registrationProblem,
} from '../auth/RegisterPage'

const CODE = '0123456789abcdef'
const APPROVED_TEXT = '# Title\n\nThese are the approved terms.\n\n## 1. Your account\n\n* One account per person.\n* You are 18 or older.\n'
const FIXTURE_APPROVALS = Object.fromEntries(MEMBER_POLICY_DOCUMENTS.map((d) => [d.key, { version: '1.0', effectiveDate: '2027-01-15' }]))
const FIXTURE_TEXTS = Object.fromEntries(MEMBER_POLICY_DOCUMENTS.map((d) => [`./text/${d.key}.md`, `${APPROVED_TEXT}\nThis is the ${d.title}.\n`]))
const fixturePolicies = () => approvedPolicies(FIXTURE_APPROVALS, FIXTURE_TEXTS)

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
  fireEvent.change(screen.getByLabelText('Confirm password'), { target: { value: 'a-long-password-1' } })
  fireEvent.click(screen.getByLabelText('I confirm that I am 18 or older.'))
  if (accept) fireEvent.click(screen.getByLabelText(/I have read and agree to the Terms of Use/))
  fireEvent.click(screen.getByRole('button', { name: 'Create account' }))
}

describe('member policies: off until counsel approves and a reviewed PR publishes them', () => {
  it('nothing is published or approved in this build', () => {
    expect(POLICIES_PUBLISHED).toBe(false)
    expect(registrationPolicies()).toBeNull()
    expect(APPROVED_MEMBER_POLICIES).toEqual([])
    expect(POLICY_TEXT_FILES).toEqual([])
    expect(approvedPolicyPaths()).toEqual([])
    for (const d of MEMBER_POLICY_DOCUMENTS) expect((approvals as Record<string, unknown>)[d.key], d.key).toBeNull()
  })

  it('publishing needs all four approved texts: the flag alone never opens registration', () => {
    if (POLICIES_PUBLISHED) expect(completePolicySet(), 'POLICIES_PUBLISHED is true but not every document is approved').not.toBeNull()
    expect(registrationPolicies(true, completePolicySet())).toBeNull()
    expect(registrationPolicies(true, completePolicySet(fixturePolicies().slice(0, 3)))).toBeNull()
    expect(registrationPolicies(false, fixturePolicies())).toBeNull()
    expect(registrationPolicies(true, fixturePolicies())?.map((p) => p.key)).toEqual(['terms', 'privacy', 'standards', 'rewards'])
  })

  it('a draft is never treated as approved: the v0.1 drafts, 0.x versions, missing texts and placeholders are refused', () => {
    for (const d of MEMBER_POLICY_DOCUMENTS) {
      const draft = readFileSync(d.draft, 'utf8')
      expect(looksLikeDraft(draft), d.draft).toBe(true)
      expect(approvedPolicies({ [d.key]: { version: '1.0', effectiveDate: '2027-01-15' } }, { [`./text/${d.key}.md`]: draft }), d.draft).toEqual([])
    }
    expect(policyApproval('terms', { terms: { version: '0.1', effectiveDate: '2027-01-15' } })).toBeNull()
    expect(policyApproval('terms', { terms: { version: '1.0' } })).toBeNull()
    expect(policyApproval('terms', { terms: { version: '1.0', effectiveDate: '2027-01-15' } })).toEqual({ version: '1.0', effectiveDate: '2027-01-15' })
    expect(approvedPolicies(FIXTURE_APPROVALS, {})).toEqual([])
    for (const marker of ['[Legal entity name]', '[parameter: pool share]', 'Review note: check this', 'DRAFT v0.2', 'Not in force.'])
      expect(looksLikeDraft(`${APPROVED_TEXT}${marker}`), marker).toBe(true)
    expect(looksLikeDraft(APPROVED_TEXT)).toBe(false)
  })
})

describe('nothing public changes now', () => {
  it('the policy addresses are not served: the member app address sends them to /app, other builds show not found', async () => {
    for (const d of MEMBER_POLICY_DOCUMENTS) {
      expect(resolveEntry({ hostname: 'app.splitpost.ca', pathname: d.path, search: '', hash: '' }), d.path).toEqual({ kind: 'member', redirectTo: '/app' })
      render(
        <AuthProvider client={makeClient() as unknown as SupabaseClient}>
          <MemoryRouter initialEntries={[d.path]}>
            <PublicRoutes />
          </MemoryRouter>
        </AuthProvider>,
      )
      expect(await screen.findByText('Page not found'), d.path).toBeTruthy()
      cleanup()
    }
  })

  it('on the production address registration stays closed, and the preview form shows the review note, no policies and records none', async () => {
    expect(registrationOpenHere()).toBe(true) // jsdom is not app.splitpost.ca
    const client = makeClient()
    renderRegister(client, { open: false })
    expect(await screen.findByText("Splitpost isn't open to new members yet")).toBeTruthy()
    cleanup()
    renderRegister(client, {})
    await screen.findByTestId('register-form')
    expect(screen.getByTestId('policies-pending')).toBeTruthy()
    expect(screen.queryByTestId('policies')).toBeNull()
    fill(null)
    await screen.findByText(/Check your email/)
    const data = (client.auth.signUp.mock.calls[0] as unknown as [{ options: { data: Record<string, unknown> } }])[0].options.data
    expect(data).toEqual({ registration_code: CODE, adult_attested: true })
  })

  it('no page links to a policy page', async () => {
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
      expect(link.closest('li')?.textContent).toBe(`${d.title} (version 1.0)`)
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
      policies_accepted: { wording: POLICY_ACCEPTANCE_WORDING, terms: '1.0', privacy: '1.0', standards: '1.0', rewards: '1.0' },
    })
    expect(policyAcceptance(fixturePolicies())).toEqual(data.policies_accepted)
  })

  it('explains the server refusing a sign-up without the current versions', () => {
    expect(registrationProblem('Registration needs your acceptance of the current Splitpost terms and policies.')).toMatch(/accept the current Splitpost terms and policies/)
  })

  it('an approved document gets its page with its version, and its address is served on the member app', () => {
    const p = fixturePolicies()[0] as ApprovedPolicy
    render(
      <MemoryRouter>
        <PolicyPage policy={p} backTo="/app" />
      </MemoryRouter>,
    )
    const page = screen.getByTestId('policy-terms')
    expect(within(page).getByRole('heading', { level: 1 }).textContent).toBe('Terms of Use')
    expect(page.textContent).toContain('Version 1.0, effective 2027-01-15')
    expect(within(page).getByRole('heading', { level: 2 }).textContent).toBe('1. Your account')
    expect(within(page).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['One account per person.', 'You are 18 or older.'])
    expect(approvedPolicyPaths(FIXTURE_APPROVALS)).toEqual(['/terms', '/member-privacy', '/community-standards', '/rewards-rules'])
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
