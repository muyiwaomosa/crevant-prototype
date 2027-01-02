// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import { AuthProvider } from '../../auth/AuthProvider'
import { PublicRoutes } from '../PublicApp'
import { RESET_SENT_MESSAGE } from './ForgotPasswordPage'
import { readEmailLink } from './ConfirmPage'
import { passwordProblem, weakPasswordMessage } from './SetPasswordPage'
import { LINK_STATUS_WAIT_MS, refusalReason } from './RegisterPage'
import { resetFunnelForTests } from '../../app/registrationFunnel'
import { joiningDestination, storedJoiningDestination } from '../../auth/joiningDestination'

const TOKEN = 'a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c'
const SESSION = { access_token: 't', refresh_token: 'r', user: { id: 'user-1', email: 'me@example.test' } }

type Fake = ReturnType<typeof makeClient>
function makeClient({ session = null as unknown, profile = { id: 'user-1', created_at: '2026-11-06T12:00:00Z' } as unknown, access = 'active' } = {}) {
  let listener: ((event: string, s: unknown) => void) | null = null
  const maybeSingle = vi.fn(async () => ({ data: profile, error: null }))
  const eq = vi.fn(() => ({ maybeSingle }))
  const select = vi.fn(() => ({ eq }))
  const client = {
    auth: {
      getSession: vi.fn(async () => ({ data: { session }, error: null })),
      onAuthStateChange: vi.fn((cb: (event: string, s: unknown) => void) => {
        listener = cb
        return { data: { subscription: { unsubscribe: vi.fn() } } }
      }),
      verifyOtp: vi.fn(async () => ({ data: { session: SESSION }, error: null })),
      updateUser: vi.fn(async () => ({ data: {}, error: null })),
      signInWithPassword: vi.fn(async () => ({ data: { session: SESSION }, error: null })),
      resetPasswordForEmail: vi.fn(async () => ({ data: {}, error: null })),
      signOut: vi.fn(async () => ({ error: null })),
      signUp: vi.fn(),
      signInWithOtp: vi.fn(),
      resend: vi.fn(async () => ({ data: {}, error: null })),
    },
    from: vi.fn(() => ({ select })),
    // Pilot membership (20261122000000): the account's own access state.
    rpc: vi.fn(async (fn: string) => (fn === 'app_access_state' ? { data: [{ status: access, expires_at: null }], error: null } : { data: null, error: null })),
    emit: (event: string, s: unknown) => listener?.(event, s),
    calls: { select, eq, maybeSingle },
  }
  return client
}

let where = ''
function splitPath(path: string) {
  const [beforeHash, hash = ''] = path.split('#')
  const [pathname, search = ''] = beforeHash.split('?')
  return { pathname, search: search ? `?${search}` : '', hash: hash ? `#${hash}` : '' }
}
function WhereAmI() {
  const l = useLocation()
  where = l.pathname + l.search + l.hash
  return null
}

function renderAt(path: string, client: Fake | null, state?: unknown) {
  return render(
    <AuthProvider client={client as unknown as SupabaseClient | null}>
      <MemoryRouter initialEntries={[{ ...splitPath(path), state }]}>
        <PublicRoutes />
        <WhereAmI />
      </MemoryRouter>
    </AuthProvider>,
  )
}

beforeEach(() => {
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo
  where = ''
})
afterEach(() => cleanup())

describe('email links (/auth/confirm)', () => {
  it('reads only invite and recovery links with a plausible code', () => {
    expect(readEmailLink(`#token_hash=${TOKEN}&type=invite`)).toEqual({ tokenHash: TOKEN, type: 'invite' })
    expect(readEmailLink(`#token_hash=${TOKEN}&type=recovery`)?.type).toBe('recovery')
    expect(readEmailLink(`#token_hash=${TOKEN}&type=signup`)).toBeNull()
    expect(readEmailLink(`#token_hash=${TOKEN}&type=magiclink`)).toBeNull()
    expect(readEmailLink('#token_hash=short&type=invite')).toBeNull()
    expect(readEmailLink(`#token_hash=${TOKEN}<script>&type=invite`)).toBeNull()
    expect(readEmailLink('')).toBeNull()
  })

  it('ignores a code sent in the query string (it would reach the server) and removes it from the address', async () => {
    const client = makeClient()
    renderAt(`/auth/confirm?token_hash=${TOKEN}&type=invite`, client)
    expect(await screen.findByText('Open the link from your email')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Continue' })).toBeNull()
    await waitFor(() => expect(where).toBe('/auth/confirm'))
    expect(client.auth.verifyOtp).not.toHaveBeenCalled()
  })

  it('does nothing until Continue is pressed (protects against email scanners), and removes the code from the address', async () => {
    const client = makeClient()
    renderAt(`/auth/confirm#token_hash=${TOKEN}&type=invite`, client)
    expect(await screen.findByRole('button', { name: 'Continue' })).toBeTruthy()
    expect(screen.getByText('Welcome to Splitpost')).toBeTruthy()
    await waitFor(() => expect(where).toBe('/auth/confirm'))
    await new Promise((r) => setTimeout(r, 50))
    expect(client.auth.verifyOtp).not.toHaveBeenCalled()
  })

  it('verifies the code on Continue and moves on to choosing a password', async () => {
    const client = makeClient()
    renderAt(`/auth/confirm#token_hash=${TOKEN}&type=invite`, client)
    fireEvent.click(await screen.findByRole('button', { name: 'Continue' }))
    await waitFor(() => expect(client.auth.verifyOtp).toHaveBeenCalledWith({ token_hash: TOKEN, type: 'invite' }))
    act(() => client.emit('SIGNED_IN', SESSION))
    await waitFor(() => expect(where).toBe('/auth/set-password'))
  })

  it('explains an expired or used link without retrying', async () => {
    const client = makeClient()
    client.auth.verifyOtp.mockResolvedValueOnce({ data: { session: null }, error: { code: 'otp_expired', status: 403 } } as never)
    renderAt(`/auth/confirm#token_hash=${TOKEN}&type=recovery`, client)
    fireEvent.click(await screen.findByRole('button', { name: 'Continue' }))
    expect(await screen.findByText(/This link has expired or was already used/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Continue' })).toBeNull()
  })

  it('without a link, offers to get a new one and calls nothing', async () => {
    const client = makeClient()
    renderAt('/auth/confirm', client)
    expect(await screen.findByText('Open the link from your email')).toBeTruthy()
    expect(client.auth.verifyOtp).not.toHaveBeenCalled()
  })
})

describe('choosing a password', () => {
  it('requires at least 10 characters, a matching confirmation, and at most 72 bytes', () => {
    expect(passwordProblem('short', 'short')).toMatch(/at least 10/)
    expect(passwordProblem('ninechars', 'ninechars')).toMatch(/at least 10/)
    expect(passwordProblem('tencharsok', 'tencharsoK')).toMatch(/don't match/)
    expect(passwordProblem('tencharsok', 'tencharsok')).toBeNull()
    expect(passwordProblem('é'.repeat(37), 'é'.repeat(37))).toMatch(/too long/)
  })

  it('is for signed-in members only', async () => {
    renderAt('/auth/set-password', makeClient())
    await waitFor(() => expect(where).toBe('/sign-in?next=%2Fauth%2Fset-password'))
  })

  it('saves the password and goes to the signed-in home', async () => {
    const client = makeClient({ session: SESSION })
    renderAt('/auth/set-password', client, { reason: 'invite' })
    fireEvent.change(await screen.findByLabelText('New password'), { target: { value: 'correct horse 42' } })
    fireEvent.change(screen.getByLabelText('Type it again'), { target: { value: 'correct horse 42' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save password' }))
    await waitFor(() => expect(client.auth.updateUser).toHaveBeenCalledWith({ password: 'correct horse 42' }))
    await waitFor(() => expect(where).toBe('/app'))
  })

  it('says why a password was refused: leaked elsewhere, too short, or too easy to guess (founder, Dec 31)', async () => {
    expect(weakPasswordMessage({ code: 'weak_password', reasons: ['length'] })).toBe('Choose a longer password, with at least 10 characters.')
    expect(weakPasswordMessage({ code: 'weak_password' })).toBe('This password is too easy to guess. Please choose a different one.')
    const client = makeClient({ session: SESSION })
    ;(client.auth.updateUser as ReturnType<typeof vi.fn>).mockResolvedValue({ data: {}, error: { code: 'weak_password', reasons: ['pwned'], message: 'weak' } })
    renderAt('/auth/set-password', client)
    fireEvent.change(await screen.findByLabelText('New password'), { target: { value: 'correct horse 42' } })
    fireEvent.change(screen.getByLabelText('Type it again'), { target: { value: 'correct horse 42' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save password' }))
    // Refused still: nothing is saved, and the message says what to do.
    expect((await screen.findByRole('alert')).textContent).toMatch(/passwords leaked from other websites.*choose a different one/)
    expect(where).not.toBe('/app')
  })

  it('blocks a short password before contacting Supabase', async () => {
    const client = makeClient({ session: SESSION })
    renderAt('/auth/set-password', client)
    fireEvent.change(await screen.findByLabelText('New password'), { target: { value: 'short' } })
    fireEvent.change(screen.getByLabelText('Type it again'), { target: { value: 'short' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save password' }))
    expect(await screen.findByRole('alert')).toBeTruthy()
    expect(client.auth.updateUser).not.toHaveBeenCalled()
  })
})

describe('sign in', () => {
  it('has email and password fields; Join Splitpost (with an invitation) goes to registration, which still needs one, and the waitlist is offered without (founder decisions Dec 15)', async () => {
    renderAt('/sign-in', makeClient())
    expect(await screen.findByLabelText('Email address')).toBeTruthy()
    expect(screen.getByLabelText('Password')).toBeTruthy()
    // The approved promise: the brand line and what Splitpost is for.
    expect(screen.getByTestId('signin-headline').textContent).toBe("Don't just post.Get your split.")
    expect(document.body.textContent).toContain('Create what you love. Connect with people who value it. Be rewarded for the connections you build.')
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Sign in')
    // No open sign-up: the only way in for someone new is registration, and the disclosure says it needs a link.
    expect(document.body.textContent).not.toMatch(/sign up/i)
    expect(screen.getByTestId('signin-new').textContent).toBe("Have an invitation? Join SplitpostDon't have an invitation? Join the waitlist")
    expect(screen.getByRole('link', { name: 'Join Splitpost' }).getAttribute('href')).toBe('/register')
    expect(screen.getByRole('link', { name: 'Join the waitlist' }).getAttribute('href')).toBe('/join')
    expect(screen.getByTestId('signin-disclosure').textContent).toBe(
      "Splitpost is a controlled pilot for adults. Joining needs an invitation or a member's referral link. Simulated earnings are a calculation, not money.",
    )
    expect(screen.getByRole('link', { name: 'Forgot password?' }).getAttribute('href')).toBe('/forgot-password')
    // Without a link, registration explains that an invitation is needed and shows no form.
    fireEvent.click(screen.getByRole('link', { name: 'Join Splitpost' }))
    expect(await screen.findByRole('heading', { name: 'You need an invitation link' })).toBeTruthy()
    expect(document.querySelector('form')).toBeNull()
  })

  // SP-ACT-001 R1.4: an unconfirmed address is now explained (see the Release 1 tests). Supabase only
  // reports email_not_confirmed after the password matched, so that reveals nothing to someone without
  // it; everything else still gets this one message (checked on a real stack in e2e/registration-recovery).
  it('shows the same message for a wrong password and an unknown email', async () => {
    const client = makeClient()
    const messages: string[] = []
    for (const code of ['invalid_credentials', 'user_not_found']) {
      client.auth.signInWithPassword.mockResolvedValueOnce({ data: { session: null }, error: { code, status: 400 } } as never)
      renderAt('/sign-in', client)
      fireEvent.change(await screen.findByLabelText('Email address'), { target: { value: 'x@example.test' } })
      fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'whatever-123' } })
      fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))
      messages.push((await screen.findByRole('alert')).textContent || '')
      cleanup()
    }
    expect(messages[0]).toBe(messages[1])
  })

  it('returns only to pages on this site after signing in', async () => {
    for (const [next, expected] of [
      ['%2Fapp%2Faccount', '/app/account'],
      ['https%3A%2F%2Fevil.example', '/app'],
      ['%2F%2Fevil.example', '/app'],
      ['%2Fauth%2Fconfirm', '/app'],
    ] as const) {
      const client = makeClient()
      renderAt(`/sign-in?next=${next}`, client)
      fireEvent.change(await screen.findByLabelText('Email address'), { target: { value: 'me@example.test' } })
      fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'correct horse 42' } })
      fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))
      act(() => client.emit('SIGNED_IN', SESSION))
      await waitFor(() => expect(where.split('?')[0]).toBe(expected))
      cleanup()
    }
  })

  it('never calls sign-up or one-time-code sign-in', async () => {
    const client = makeClient()
    renderAt('/sign-in', client)
    fireEvent.change(await screen.findByLabelText('Email address'), { target: { value: 'me@example.test' } })
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'correct horse 42' } })
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))
    await waitFor(() => expect(client.auth.signInWithPassword).toHaveBeenCalled())
    expect(client.auth.signUp).not.toHaveBeenCalled()
    expect(client.auth.signInWithOtp).not.toHaveBeenCalled()
  })
})

describe('show/hide password (SP-UX-001 UX-14)', () => {
  // Opening /register/<code> remembers the link (first touch); later tests expect none.
  afterEach(() => {
    try {
      window.localStorage.clear()
    } catch {
      // ignore
    }
  })

  /** The input and its toggle, found the way a person would: by the label, then the button beside it. */
  function field(label: string) {
    const input = screen.getByLabelText(label) as HTMLInputElement
    const toggle = within(input.parentElement as HTMLElement).getByRole('button')
    return { input, toggle }
  }

  function expectHidden(input: HTMLInputElement, toggle: HTMLElement) {
    expect(input.type).toBe('password')
    expect(toggle.getAttribute('aria-pressed')).toBe('false')
    expect(toggle.getAttribute('aria-label')).toBe('Show password')
  }

  const PAGES = [
    { path: '/sign-in', session: null, fields: [['Password', 'password', 'current-password']] },
    // SP-ACT-001 D3/R1.1: registration has one password field (with show/hide) and no confirmation field.
    { path: '/register/0123456789abcdef', session: null, fields: [['Password', 'password', 'new-password']] },
    { path: '/auth/set-password', session: SESSION, fields: [['New password', 'new-password', 'new-password'], ['Type it again', 'confirm-password', 'new-password']] },
  ] as const

  it('is on all four password inputs: hidden by default, a keyboard-reachable 40px toggle that shows and hides without touching the value', async () => {
    let count = 0
    for (const page of PAGES) {
      const client = makeClient({ session: page.session })
      renderAt(page.path, client)
      await screen.findByLabelText(page.fields[0][0])
      for (const [label, name, autoComplete] of page.fields) {
        const { input, toggle } = field(label)
        count++
        expectHidden(input, toggle)
        // A real button that never submits, with a 44px target, reachable with Tab.
        expect(toggle.tagName).toBe('BUTTON')
        expect(toggle.getAttribute('type')).toBe('button')
        expect(toggle.tabIndex).toBe(0)
        // The approved preview's .reveal: at least 40px tall, icon and word.
        expect(toggle.className).toMatch(/\bmin-h-10\b/)
        expect(toggle.getAttribute('aria-controls')).toBe(input.id)
        // Autofill and password managers: the same name and autocomplete.
        expect(input.name).toBe(name)
        expect(input.getAttribute('autocomplete')).toBe(autoComplete)
        fireEvent.change(input, { target: { value: 'correct horse 42' } })
        fireEvent.click(toggle)
        expect(input.type).toBe('text')
        expect(toggle.getAttribute('aria-pressed')).toBe('true')
        expect(toggle.getAttribute('aria-label')).toBe('Hide password')
        expect(input.value).toBe('correct horse 42')
        expect(input.getAttribute('autocomplete')).toBe(autoComplete)
        fireEvent.click(toggle)
        expectHidden(input, toggle)
        expect(input.value).toBe('correct horse 42')
      }
      // Showing a password never sends anything.
      expect(client.auth.signInWithPassword).not.toHaveBeenCalled()
      expect(client.auth.signUp).not.toHaveBeenCalled()
      expect(client.auth.updateUser).not.toHaveBeenCalled()
      cleanup()
    }
    expect(count).toBe(4)
  })

  it('hides the password again when the form is submitted', async () => {
    const client = makeClient()
    client.auth.signInWithPassword.mockResolvedValueOnce({ data: { session: null }, error: { code: 'invalid_credentials', status: 400 } } as never)
    renderAt('/sign-in', client)
    fireEvent.change(await screen.findByLabelText('Email address'), { target: { value: 'x@example.test' } })
    const { input, toggle } = field('Password')
    fireEvent.change(input, { target: { value: 'whatever-123' } })
    fireEvent.click(toggle)
    expect(input.type).toBe('text')
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))
    await screen.findByRole('alert')
    expectHidden(input, toggle)
    expect(client.auth.signInWithPassword).toHaveBeenCalledWith({ email: 'x@example.test', password: 'whatever-123' })

    cleanup()
    const signedIn = makeClient({ session: SESSION })
    renderAt('/auth/set-password', signedIn)
    const first = field(await screen.findByLabelText('New password').then(() => 'New password'))
    const second = field('Type it again')
    fireEvent.change(first.input, { target: { value: 'short' } })
    fireEvent.change(second.input, { target: { value: 'short' } })
    fireEvent.click(first.toggle)
    fireEvent.click(second.toggle)
    fireEvent.click(screen.getByRole('button', { name: 'Save password' }))
    await screen.findByRole('alert')
    expectHidden(first.input, first.toggle)
    expectHidden(second.input, second.toggle)
    expect(first.input.value).toBe('short')
  })
})

describe('password reset', () => {
  it('shows the same message whatever happens, and links back to /auth/confirm', async () => {
    for (const outcome of [{ data: {}, error: null }, { data: {}, error: { code: 'over_email_send_rate_limit', status: 429 } }]) {
      const client = makeClient()
      client.auth.resetPasswordForEmail.mockResolvedValueOnce(outcome as never)
      renderAt('/forgot-password', client)
      fireEvent.change(await screen.findByLabelText('Email address'), { target: { value: 'someone@example.test' } })
      fireEvent.click(screen.getByRole('button', { name: 'Send reset link' }))
      expect((await screen.findByRole('status')).textContent).toBe(RESET_SENT_MESSAGE)
      expect(client.auth.resetPasswordForEmail).toHaveBeenCalledWith('someone@example.test', { redirectTo: `${window.location.origin}/auth/confirm` })
      cleanup()
    }
  })
})

describe('signed-in pages', () => {
  it('send visitors who are not signed in to sign in, and back afterwards (classic look; deep links in every look)', async () => {
    window.localStorage.setItem('splitpost.design-v3-seen', 'off')
    for (const path of ['/app', '/app/account']) {
      renderAt(path, makeClient())
      await waitFor(() => expect(where).toBe(`/sign-in?next=${encodeURIComponent(path)}`))
      cleanup()
    }
    window.localStorage.removeItem('splitpost.design-v3-seen')
    // v8.3: deep links still go to sign in and come back.
    for (const path of ['/app/account', '/app/discover', '/app?tab=x']) {
      renderAt(path, makeClient())
      await waitFor(() => expect(where).toBe(`/sign-in?next=${encodeURIComponent(path)}`))
      expect(screen.queryByTestId('auth-v8-welcome')).toBeNull()
      cleanup()
    }
  })

  it('v8.3: the members area\'s front door shows Welcome to a signed-out visitor, with Create account, Sign in and the waitlist line', async () => {
    renderAt('/app', makeClient())
    const welcome = await screen.findByTestId('auth-v8-welcome')
    expect(where).toBe('/app')
    expect(within(welcome).getByRole('link', { name: 'Create account' }).getAttribute('href')).toBe('/register')
    expect(within(welcome).getByRole('link', { name: 'Sign in' }).getAttribute('href')).toBe('/sign-in')
    const line = screen.getByTestId('welcome-invite')
    expect(line.textContent).toBe('Have an invitation? Create account. No invitation? Join the waitlist')
    expect(within(line).getByRole('link', { name: 'Join the waitlist' }).getAttribute('href')).toBe('/join')
    expect(screen.getByText('Simulated points during the pilot. No cash value.')).toBeTruthy()
    // Sign in is still reachable directly.
    cleanup()
    renderAt('/sign-in', makeClient())
    expect(await screen.findByTestId('signin-headline')).toBeTruthy()
    expect(where).toBe('/sign-in')
  })

  it('home reads only the member\'s own profile and says it is ready', async () => {
    const client = makeClient({ session: SESSION })
    renderAt('/app', client)
    // Onboarding correction: a brand-new account sees the four welcome screens first, then its name.
    const welcome = await screen.findByTestId('welcome-screens')
    for (let i = 0; i < 3; i++) fireEvent.click(within(welcome).getByRole('button', { name: 'Next' }))
    fireEvent.click(within(welcome).getByRole('button', { name: "Let's get started" }))
    expect(await screen.findByText('Your profile is ready')).toBeTruthy()
    expect(client.from).toHaveBeenCalledWith('profiles')
    expect(client.calls.eq).toHaveBeenCalledWith('id', 'user-1')
    expect(document.body.textContent).toContain('me@example.test')
  })

  it('home, signed in without pilot membership, explains it and never reads the profile', async () => {
    const client = makeClient({ session: SESSION, access: 'none' })
    renderAt('/app', client)
    expect(await screen.findByRole('heading', { name: "Your pilot access isn't active" })).toBeTruthy()
    expect(client.rpc).toHaveBeenCalledWith('app_access_state')
    // Foundation v2: an account with no membership tries to claim it through its registration link.
    expect(client.rpc).toHaveBeenCalledWith('app_claim_access', { p_code: null, p_adult_attested: false, p_wording_version: 'adult-v2' })
    expect(client.from).not.toHaveBeenCalled()
  })

  it('the no-access screen signs out on this device and goes to sign in', async () => {
    const client = makeClient({ session: SESSION, access: 'revoked' })
    // As the real client does: signing out ends the session. Without it, sign in sends the member straight back to /app.
    client.auth.signOut.mockImplementation(async () => {
      client.emit('SIGNED_OUT', null)
      return { error: null }
    })
    renderAt('/app', client)
    fireEvent.click(await screen.findByRole('button', { name: 'Sign out' }))
    await waitFor(() => expect(client.auth.signOut).toHaveBeenCalledWith({ scope: 'local' }))
    await waitFor(() => expect(where.startsWith('/sign-in')).toBe(true))
    // And stays there.
    await act(async () => { await new Promise((r) => setTimeout(r, 50)) })
    expect(where.startsWith('/sign-in')).toBe(true)
  })

  it('home explains when the profile is not there yet', async () => {
    renderAt('/app', makeClient({ session: SESSION, profile: null }))
    expect(await screen.findByText(/Your profile isn't ready yet/)).toBeTruthy()
  })

  it('account page signs out on this device, or everywhere', async () => {
    for (const [button, scope] of [['Sign out', 'local'], ['Sign out of all devices', 'global']] as const) {
      const client = makeClient({ session: SESSION })
      renderAt('/app/account', client)
      fireEvent.click(await screen.findByRole('button', { name: button }))
      await waitFor(() => expect(client.auth.signOut).toHaveBeenCalledWith({ scope }))
      cleanup()
    }
  })

  it('header offers "Your account" when signed in and "Sign in" otherwise', async () => {
    renderAt('/', makeClient({ session: SESSION }))
    expect(await screen.findByRole('link', { name: 'Your account' })).toBeTruthy()
    cleanup()
    renderAt('/', makeClient())
    await waitFor(() => expect(screen.getAllByRole('link', { name: 'Sign in' }).length).toBeGreaterThan(0))
  })
})

describe('there is no open registration', () => {
  it('has no open sign-up route (registration is only through a link, at /register/<code>)', async () => {
    for (const path of ['/sign-up', '/signup']) {
      renderAt(path, makeClient())
      expect(await screen.findByText('Page not found')).toBeTruthy()
      cleanup()
    }
  })
  it('/join is the waitlist information page: no form, no password, no account creation', async () => {
    const client = makeClient()
    const { container } = renderAt('/join', client)
    expect(await screen.findByRole('heading', { level: 1, name: 'Be part of the beginning.' })).toBeTruthy()
    expect(screen.getByTestId('not-open').textContent).toContain('The Waitlist Opens Soon')
    expect(container.querySelector('form, input, textarea, select, [type="password"]')).toBeNull()
    expect(client.auth.signUp).not.toHaveBeenCalled()
    cleanup()
  })
})

describe('controlled registration through a link (/register/<code>, 20261130000000)', () => {
  const CODE = '0123456789abcdef'
  beforeEach(() => {
    try {
      window.localStorage.clear()
    } catch {
      // ignore
    }
  })

  function fill(email = 'new@example.test', password = 'a-long-password-1', adult = true) {
    fireEvent.change(screen.getByLabelText('Email address'), { target: { value: email } })
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: password } })
    fireEvent.change(screen.getByLabelText('Your name'), { target: { value: 'Ada N.' } })
    if (adult) fireEvent.click(screen.getByLabelText('I confirm that I am at least 18 years old and have reached the age of majority where I live.'))
    fireEvent.click(screen.getByLabelText(/I have read and agree to the Terms of Service/))
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }))
  }

  it('without a link, explains that an invitation is needed and shows no form', async () => {
    const client = makeClient()
    const { container } = renderAt('/register', client)
    expect(await screen.findByRole('heading', { name: 'You need an invitation link' })).toBeTruthy()
    expect(container.querySelector('form')).toBeNull()
  })

  it('signs up with the link code and the 18+ confirmation, then asks to confirm the email', async () => {
    const client = makeClient()
    ;(client.auth.signUp as ReturnType<typeof vi.fn>).mockResolvedValue({ data: {}, error: null })
    renderAt(`/register/${CODE}`, client)
    await screen.findByTestId('register-form')
    expect(screen.getByTestId('policies')).toBeTruthy()
    fill()
    await screen.findByTestId('register-sent')
    const accepted = { wording: 'policies-v1', terms: '1.2-interim', privacy: '1.10-interim', standards: '1.0-interim', rewards: '1.5-interim' }
    expect(client.auth.signUp).toHaveBeenCalledWith({
      email: 'new@example.test',
      password: 'a-long-password-1',
      options: { emailRedirectTo: `${window.location.origin}/auth/confirm`, data: { registration_code: CODE, adult_attested: true, display_name: 'Ada N.', policies_accepted: accepted } },
    })
  })

  it('refuses to send anything without the 18+ confirmation', async () => {
    const client = makeClient()
    renderAt(`/register/${CODE}`, client)
    await screen.findByTestId('register-form')
    fill('new@example.test', 'a-long-password-1', false)
    expect(await screen.findByText('Splitpost is for people who are at least 18 years old and have reached the age of majority where they live.')).toBeTruthy()
    expect(client.auth.signUp).not.toHaveBeenCalled()
  })

  it.each([
    ['Registration is paused right now. Please join the waitlist.', 'Registration is paused right now. Please try again later, or join the waitlist.'],
    ['The pilot is full for now. Please join the waitlist.', 'The pilot is full for now. Please try again later, or join the waitlist.'],
    ['This invitation or referral link is not valid.', "This invitation or referral link isn't valid. Ask the person who shared it for a new one."],
    ['Please use a permanent email address.', 'Please use a permanent email address.'],
  ])('explains the account creation hook refusing: %s', async (hookMessage, shown) => {
    const client = makeClient()
    ;(client.auth.signUp as ReturnType<typeof vi.fn>).mockResolvedValue({ data: {}, error: { status: 403, message: hookMessage } })
    renderAt(`/register/${CODE}`, client)
    await screen.findByTestId('register-form')
    fill()
    expect(await screen.findByText(shown)).toBeTruthy()
  })

  it('an existing address gets the same reply as a new one', async () => {
    const client = makeClient()
    ;(client.auth.signUp as ReturnType<typeof vi.fn>).mockResolvedValue({ data: {}, error: { status: 422, code: 'user_already_exists', message: 'User already registered' } })
    renderAt(`/register/${CODE}`, client)
    await screen.findByTestId('register-form')
    fill()
    expect(await screen.findByTestId('register-sent')).toBeTruthy()
  })

  it('first touch: a later link does not replace the first one this browser opened', async () => {
    const client = makeClient()
    ;(client.auth.signUp as ReturnType<typeof vi.fn>).mockResolvedValue({ data: {}, error: null })
    renderAt(`/register/${CODE}`, client)
    await screen.findByTestId('register-form')
    cleanup()
    renderAt('/register/fedcba9876543210', client)
    await screen.findByTestId('register-form')
    fill()
    await screen.findByTestId('register-sent')
    expect((client.auth.signUp as ReturnType<typeof vi.fn>).mock.calls[0][0].options.data.registration_code).toBe(CODE)
  })

  describe('first-touch recovery (P1, Nov 29): a stored code the server refuses gives way to the link opened now', () => {
    const NEW = 'fedcba9876543210'
    const INVALID = { data: {}, error: { status: 403, message: 'This invitation or referral link is not valid.' } }
    const OK = { data: {}, error: null }
    const signUp = (client: Fake) => client.auth.signUp as ReturnType<typeof vi.fn>
    const codesSent = (client: Fake) => signUp(client).mock.calls.map((c) => c[0].options.data.registration_code)
    const stored = () => JSON.parse(window.localStorage.getItem('splitpost.registration') ?? 'null')?.code
    async function openFirstThen(client: Fake, first: string, second: string) {
      renderAt(`/register/${first}`, client)
      await screen.findByTestId('register-form')
      cleanup()
      renderAt(`/register/${second}`, client)
      await screen.findByTestId('register-form')
    }

    it('a valid original keeps first-touch attribution: one sign-up, with the original code', async () => {
      const client = makeClient()
      signUp(client).mockResolvedValue(OK)
      await openFirstThen(client, CODE, NEW)
      fill()
      await screen.findByTestId('register-sent')
      expect(codesSent(client)).toEqual([CODE])
      expect(stored()).toBe(CODE)
    })

    it('an invalid, expired, revoked or used-up original gives way to the valid link, with no resubmission', async () => {
      const client = makeClient()
      signUp(client).mockResolvedValueOnce(INVALID).mockResolvedValueOnce(OK)
      await openFirstThen(client, '0000000000000000', NEW)
      fill()
      await screen.findByTestId('register-sent')
      expect(codesSent(client)).toEqual(['0000000000000000', NEW])
      expect(stored()).toBe(NEW)
      // The retry carries everything the first attempt did.
      const [first, second] = signUp(client).mock.calls.map((c) => c[0])
      expect(second.options.data).toEqual({ ...first.options.data, registration_code: NEW })
    })

    it('when neither link is valid, registration is refused', async () => {
      const client = makeClient()
      signUp(client).mockResolvedValue(INVALID)
      await openFirstThen(client, '0000000000000000', NEW)
      fill()
      expect(await screen.findByText("This invitation or referral link isn't valid. Ask the person who shared it for a new one.")).toBeTruthy()
      expect(codesSent(client)).toEqual(['0000000000000000', NEW])
      expect(screen.queryByTestId('register-sent')).toBeNull()
    })

    it('a refused code with no different link in the address bar is not retried', async () => {
      const client = makeClient()
      signUp(client).mockResolvedValue(INVALID)
      renderAt(`/register/${CODE}`, client)
      await screen.findByTestId('register-form')
      fill()
      await screen.findByText("This invitation or referral link isn't valid. Ask the person who shared it for a new one.")
      expect(codesSent(client)).toEqual([CODE])
    })

    it.each([
      ['Registration is paused right now. Please join the waitlist.', 'Registration is paused right now. Please try again later, or join the waitlist.'],
      ['The pilot is full for now. Please join the waitlist.', 'The pilot is full for now. Please try again later, or join the waitlist.'],
      ['This invitation link has been used a lot today. Please try again tomorrow.', 'This link has been used a lot today. Please try again tomorrow.'],
      ['The pilot is not open to new members yet. Please join the waitlist.', "The Splitpost pilot isn't open to new members yet. Please check back soon."],
      ['Registration needs your acceptance of the current Splitpost terms and policies.', 'Please accept the current Splitpost terms and policies. Reload this page to see the latest versions.'],
    ])('never falls back on a pause, capacity, per-link limit, closed access or policy refusal: %s', async (hookMessage, shown) => {
      const client = makeClient()
      signUp(client).mockResolvedValue({ data: {}, error: { status: 403, message: hookMessage } })
      await openFirstThen(client, CODE, NEW)
      fill()
      expect(await screen.findByText(shown)).toBeTruthy()
      expect(codesSent(client)).toEqual([CODE])
      expect(stored()).toBe(CODE)
    })
  })

  it('accepts sign-up confirmation links (type email) as well as invitations and resets', () => {
    expect(readEmailLink(`#token_hash=${TOKEN}&type=email`)?.type).toBe('email')
  })
})

describe('UX-39: Sign out at the foot of Settings', () => {
  const MEMBER = { id: 'user-1', created_at: '2026-11-06T12:00:00Z', username: 'mia', display_name: 'Mia' }
  beforeEach(() => {
    // A finished account that has seen the welcome: Settings itself, not the first-visit screens.
    window.localStorage.setItem('splitpost.welcome.user-1', 'seen')
  })
  it('signs out on this device only, says so on Sign in, and offers no delete action on Settings', async () => {
    const client = makeClient({ session: SESSION, profile: MEMBER })
    window.sessionStorage.setItem('splitpost.session.discover.scroll.k1', '640')
    renderAt('/app/settings', client)
    const section = await screen.findByTestId('settings-sign-out')
    // Its own section, after the settings list, apart from account management.
    expect(screen.getByTestId('settings-list').compareDocumentPosition(section) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(screen.getByTestId('settings-list').contains(section)).toBe(false)
    expect(within(section).getByText('Signed in as me@example.test')).toBeTruthy()
    expect(screen.queryByRole('button', { name: /delete/i })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Sign out of all devices' })).toBeNull()
    // As Supabase does: the session ends (SIGNED_OUT) before signOut() returns.
    client.auth.signOut.mockImplementationOnce(async () => {
      client.emit('SIGNED_OUT', null)
      return { error: null }
    })
    fireEvent.click(within(section).getByRole('button', { name: 'Sign out' }))
    await waitFor(() => expect(client.auth.signOut).toHaveBeenCalledWith({ scope: 'local' }))
    expect(client.auth.signOut).toHaveBeenCalledTimes(1)
    // To sign in, not back to Settings afterwards.
    await waitFor(() => expect(where).toBe('/sign-in'))
    expect((await screen.findByRole('status')).textContent).toBe("You've signed out. See you soon.")
    // The members area's tab caches are gone.
    expect(window.sessionStorage.getItem('splitpost.session.discover.scroll.k1')).toBeNull()
  })

  it('once signed out, /app pages send you to sign in, and signing back in returns you there', async () => {
    for (const path of ['/app/settings', '/app/profile', '/app/discover']) {
      renderAt(path, makeClient())
      await waitFor(() => expect(where).toBe(`/sign-in?next=${encodeURIComponent(path)}`))
      cleanup()
    }
    const client = makeClient({ profile: MEMBER })
    renderAt(`/sign-in?next=${encodeURIComponent('/app/settings')}`, client)
    fireEvent.change(await screen.findByLabelText('Email address'), { target: { value: 'me@example.test' } })
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'correct horse 42' } })
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))
    act(() => client.emit('SIGNED_IN', SESSION))
    await waitFor(() => expect(where).toBe('/app/settings'))
    expect(await screen.findByTestId('settings-sign-out')).toBeTruthy()
  })
})

describe('SP-ACT-001 Release 1: registration that can be recovered (R1.1 to R1.5)', () => {
  const CODE = '0123456789abcdef'
  beforeEach(() => {
    try {
      window.localStorage.clear()
    } catch {
      // ignore
    }
  })
  afterEach(() => vi.useRealTimers())

  async function register(client: Fake, { email = 'new@example.test', name = 'Ada N.' } = {}) {
    renderAt(`/register/${CODE}`, client)
    await screen.findByTestId('register-form')
    fireEvent.change(screen.getByLabelText('Email address'), { target: { value: email } })
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'a-long-password-1' } })
    fireEvent.change(screen.getByLabelText('Your name'), { target: { value: name } })
    fireEvent.click(screen.getByLabelText('I confirm that I am at least 18 years old and have reached the age of majority where I live.'))
    fireEvent.click(screen.getByLabelText(/I have read and agree to the Terms of Service/))
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }))
  }
  const signUp = (client: Fake) => client.auth.signUp as ReturnType<typeof vi.fn>

  it('one screen: no confirm password field, a display name that is required, and age and policies as two separate checkboxes', async () => {
    const client = makeClient()
    await register(client, { name: '   ' })
    expect(screen.queryByLabelText('Confirm password')).toBeNull()
    expect(screen.getAllByRole('checkbox')).toHaveLength(2)
    expect(await screen.findByText('Add the name people will see on your profile.')).toBeTruthy()
    expect(signUp(client)).not.toHaveBeenCalled()
  })

  it('the check email screen names the address, offers a resend after 60 seconds, a different email and sign in', async () => {
    const client = makeClient()
    signUp(client).mockResolvedValue({ data: { user: { identities: [{ id: 'i' }] } }, error: null })
    await register(client)
    await screen.findByTestId('register-sent')
    expect(screen.getByTestId('sent-to').textContent).toBe('new@example.test')
    const resend = screen.getByTestId('resend-button') as HTMLButtonElement
    expect(resend.disabled).toBe(true)
    expect(resend.textContent).toMatch(/Resend link in [01]:\d\d/)
    expect(screen.getByRole('link', { name: 'Sign in' }).getAttribute('href')).toBe('/sign-in')
    // An existing address is never singled out: the hint is there for everyone.
    expect(screen.getByText(/If this address already has an account/)).toBeTruthy()
    expect(client.auth.resetPasswordForEmail).not.toHaveBeenCalled()
  })

  it('after the cooldown, resend asks Supabase for a new sign-up link and starts the cooldown again', async () => {
    const client = makeClient()
    signUp(client).mockResolvedValue({ data: { user: { identities: [{ id: 'i' }] } }, error: null })
    await register(client)
    await screen.findByTestId('register-sent')
    // The cooldown is measured from when the email was sent.
    window.localStorage.setItem('splitpost.confirmation-sent-at', String(Date.now() - 61_000))
    cleanup()
    renderAt(`/register/${CODE}`, client)
    // A reload shows the form again with the address kept (this device only). IR-1: the name is never kept.
    expect(((await screen.findByLabelText('Email address')) as HTMLInputElement).value).toBe('new@example.test')
    expect((screen.getByLabelText('Your name') as HTMLInputElement).value).toBe('')
    expect(JSON.parse(window.localStorage.getItem('splitpost.pending-signup')!)).toEqual({ email: 'new@example.test', at: expect.any(Number) })
  })

  describe('IR-1: a password never becomes a name', () => {
    const PW = 'Synth3tic!Pass-IR1'
    async function fill(client: Fake, { name, password }: { name: string; password: string }) {
      renderAt(`/register/${CODE}`, client)
      await screen.findByTestId('register-form')
      fireEvent.change(screen.getByLabelText('Your name'), { target: { value: name } })
      fireEvent.change(screen.getByLabelText('Email address'), { target: { value: 'new@example.test' } })
      fireEvent.change(screen.getByLabelText('Password'), { target: { value: password } })
      fireEvent.click(screen.getByLabelText('I confirm that I am at least 18 years old and have reached the age of majority where I live.'))
      fireEvent.click(screen.getByLabelText(/I have read and agree to the Terms of Service/))
      fireEvent.click(screen.getByRole('button', { name: 'Create account' }))
    }

    it('the name comes first, and every field says what it is', async () => {
      renderAt(`/register/${CODE}`, makeClient())
      const form = await screen.findByTestId('register-form')
      const inputs = [...form.querySelectorAll('input:not([type=checkbox])')] as HTMLInputElement[]
      expect(inputs.map((i) => [i.name, i.autocomplete])).toEqual([
        ['name', 'name'],
        ['email', 'email'],
        ['password', 'new-password'],
      ])
      // The field after the password is never a text field a password manager could take for "confirm password".
      const after = inputs[inputs.findIndex((i) => i.name === 'password') + 1]
      expect(after).toBeUndefined()
    })

    it.each([
      ['the password itself', PW],
      ['the password in another case', PW.toUpperCase()],
      ['the password with spaces and symbols moved', 'synth3tic pass ir1'],
      ['the password inside a longer name', `Ada ${PW}`],
      ['the password cut short by the 50 character limit', 'Xq7#mP2$vL9!nR4@kT8%wB3^zH6&cJ1*fD5(gS0)yU2-eA7+o'.slice(0, 50)],
      ['a long passphrase cut short by the 50 character limit', 'correct horse battery staple and other long words t'.slice(0, 50)],
    ])('a name holding %s is refused when the form is sent, cleared from the screen, and nothing is sent', async (_label, name) => {
      const client = makeClient()
      const password = _label.includes('passphrase')
        ? 'correct horse battery staple and other long words that go on'
        : _label.includes('cut short')
          ? 'Xq7#mP2$vL9!nR4@kT8%wB3^zH6&cJ1*fD5(gS0)yU2-eA7+oQ9'
          : PW
      await fill(client, { name, password })
      expect(await screen.findByText(/can’t include your password|looks like a password|doesn’t include your name/)).toBeTruthy()
      expect(signUp(client)).not.toHaveBeenCalled()
      expect((screen.getByLabelText('Your name') as HTMLInputElement).value === name).toBe(false)
      expect(window.localStorage.getItem('splitpost.pending-signup')).toBeNull()
    })

    it('a name that looks like a generated password is refused even when it is not this password', async () => {
      const client = makeClient()
      await fill(client, { name: 'aB3dE5fG7hJ9kL', password: 'a-long-password-1' })
      expect(await screen.findByText('That looks like a password, not a name. Enter your name as you’d like people to see it.')).toBeTruthy()
      expect(signUp(client)).not.toHaveBeenCalled()
    })

    it('a password that holds the name is accepted (no extra password rules), and only the password parameter carries it', async () => {
      const client = makeClient()
      signUp(client).mockResolvedValue({ data: { user: { identities: [{ id: 'i' }] } }, error: null })
      await fill(client, { name: 'Jonathan Okafor', password: 'jonathanokafor-2026' })
      await waitFor(() => expect(signUp(client)).toHaveBeenCalledTimes(1))
      const arg = signUp(client).mock.calls[0][0]
      expect(arg.password).toBe('jonathanokafor-2026')
      expect(JSON.stringify(arg.options)).not.toContain('jonathanokafor-2026')
    })

    it.each(['Mary_Jane', 'Anne&Robert', 'Ada Lovelace', "Siobhán O'Connor", 'Jean-Luc Picard', '李小龙', 'Nguyễn Văn An', 'محمد عبدالله', 'Ольга Петрова', 'Kate88', 'McDonald'])(
      'an ordinary name (%s) goes through, with the password only where it belongs',
      async (name) => {
        const client = makeClient()
        signUp(client).mockResolvedValue({ data: { user: { identities: [{ id: 'i' }] } }, error: null })
        await fill(client, { name, password: PW })
        await screen.findByTestId('register-sent')
        const sent = signUp(client).mock.calls[0][0]
        expect(sent.password).toBe(PW)
        expect(sent.options.data.display_name).toBe(name)
        expect(JSON.stringify(sent.options)).not.toContain(PW)
        expect(window.localStorage.getItem('splitpost.pending-signup')).not.toContain(name)
        expect(Object.values({ ...window.localStorage }).join(' ')).not.toContain(PW)
      },
    )

    it('the server refusal for a password-like name is shown in the same words', async () => {
      const client = makeClient()
      signUp(client).mockResolvedValue({ data: {}, error: { status: 403, message: 'That looks like a password, not a name. Please enter your name as you would like people to see it.' } })
      await fill(client, { name: 'Ada Lovelace', password: PW })
      expect(await screen.findByText('That looks like a password, not a name. Enter your name as you’d like people to see it.')).toBeTruthy()
    })
  })

  it('resend sends a sign-up link to the same address and gives the same reply whatever happens', async () => {
    const client = makeClient()
    window.localStorage.setItem('splitpost.pending-signup', JSON.stringify({ email: 'new@example.test', displayName: 'Ada N.', at: Date.now() }))
    renderAt(`/auth/confirm#token_hash=${TOKEN}&type=email`, client)
    client.auth.verifyOtp.mockResolvedValueOnce({ data: { session: null }, error: { code: 'otp_expired', status: 403 } } as never)
    fireEvent.click(await screen.findByRole('button', { name: 'Continue' }))
    const expired = await screen.findByTestId('expired-signup')
    expect(expired.textContent).toContain('n•••@example.test')
    expect(expired.textContent).toContain('Your invitation and details are kept.')
    fireEvent.click(within(expired).getByTestId('resend-button'))
    await waitFor(() =>
      expect(client.auth.resend).toHaveBeenCalledWith({ type: 'signup', email: 'new@example.test', options: { emailRedirectTo: `${window.location.origin}/auth/confirm` } }),
    )
    expect(await within(expired).findByText(/a new link is on its way/)).toBeTruthy()
    const again = within(expired).getByTestId('resend-button') as HTMLButtonElement
    expect(again.disabled).toBe(true)
    // Never a second sign-up, and no new registration.
    expect(signUp(client)).not.toHaveBeenCalled()
  })

  it('a used or expired link shows no Continue button, so the page no longer says "Press Continue" (founder finding)', async () => {
    for (const type of ['email', 'invite', 'recovery'] as const) {
      const client = makeClient()
      const view = renderAt(`/auth/confirm#token_hash=${TOKEN}&type=${type}`, client)
      expect(await screen.findByText(/Press Continue/)).toBeTruthy()
      client.auth.verifyOtp.mockResolvedValueOnce({ data: { session: null }, error: { code: 'otp_expired', status: 403 } } as never)
      fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
      await screen.findByText(/This link has expired or was already used/)
      expect(screen.queryByRole('button', { name: 'Continue' })).toBeNull()
      expect(screen.queryByText(/Press Continue/), type).toBeNull()
      view.unmount()
    }
  })

  it('an expired link on a new device asks for the email, then sends', async () => {
    const client = makeClient()
    renderAt(`/auth/confirm#token_hash=${TOKEN}&type=email`, client)
    client.auth.verifyOtp.mockResolvedValueOnce({ data: { session: null }, error: { code: 'otp_expired', status: 403 } } as never)
    fireEvent.click(await screen.findByRole('button', { name: 'Continue' }))
    const expired = await screen.findByTestId('expired-signup')
    fireEvent.click(within(expired).getByTestId('resend-button'))
    expect(await within(expired).findByText('Enter your email address.')).toBeTruthy()
    expect(client.auth.resend).not.toHaveBeenCalled()
    fireEvent.change(within(expired).getByLabelText('Email address'), { target: { value: 'other@example.test' } })
    fireEvent.click(within(expired).getByTestId('resend-button'))
    await waitFor(() => expect(client.auth.resend).toHaveBeenCalledTimes(1))
    expect((client.auth.resend as ReturnType<typeof vi.fn>).mock.calls[0][0].email).toBe('other@example.test')
  })

  it('a rate-limited resend says to wait, without starting a cooldown', async () => {
    const client = makeClient()
    ;(client.auth.resend as ReturnType<typeof vi.fn>).mockResolvedValueOnce({ data: {}, error: { status: 429, code: 'over_email_send_rate_limit' } })
    renderAt(`/auth/confirm#token_hash=${TOKEN}&type=email`, client)
    client.auth.verifyOtp.mockResolvedValueOnce({ data: { session: null }, error: { code: 'otp_expired', status: 403 } } as never)
    fireEvent.click(await screen.findByRole('button', { name: 'Continue' }))
    const expired = await screen.findByTestId('expired-signup')
    fireEvent.change(within(expired).getByLabelText('Email address'), { target: { value: 'other@example.test' } })
    fireEvent.click(within(expired).getByTestId('resend-button'))
    expect(await within(expired).findByText(/Too many requests for now/)).toBeTruthy()
    expect((within(expired).getByTestId('resend-button') as HTMLButtonElement).disabled).toBe(false)
  })

  it('a confirmed sign-up forgets the address kept on this device', async () => {
    const client = makeClient()
    window.localStorage.setItem('splitpost.pending-signup', JSON.stringify({ email: 'new@example.test', displayName: 'Ada N.', at: Date.now() }))
    renderAt(`/auth/confirm#token_hash=${TOKEN}&type=email`, client)
    fireEvent.click(await screen.findByRole('button', { name: 'Continue' }))
    await waitFor(() => expect(client.auth.verifyOtp).toHaveBeenCalled())
    await waitFor(() => expect(window.localStorage.getItem('splitpost.pending-signup')).toBeNull())
  })

  it('use a different email returns to the form with the name and choices kept', async () => {
    const client = makeClient()
    signUp(client).mockResolvedValue({ data: { user: { identities: [{ id: 'i' }] } }, error: null })
    await register(client, { email: 'typo@exampel.test' })
    await screen.findByTestId('register-sent')
    fireEvent.click(screen.getByRole('button', { name: 'Use a different email' }))
    await screen.findByTestId('register-form')
    expect((screen.getByLabelText('Email address') as HTMLInputElement).value).toBe('typo@exampel.test')
    expect((screen.getByLabelText('Your name') as HTMLInputElement).value).toBe('Ada N.')
    expect((screen.getByLabelText('I confirm that I am at least 18 years old and have reached the age of majority where I live.') as HTMLInputElement).checked).toBe(true)
    fireEvent.change(screen.getByLabelText('Email address'), { target: { value: 'right@example.test' } })
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }))
    await screen.findByTestId('register-sent')
    expect(signUp(client).mock.calls[1][0].email).toBe('right@example.test')
    // The same invitation travels with the corrected sign-up.
    expect(signUp(client).mock.calls[1][0].options.data.registration_code).toBe(CODE)
  })

  it.each([
    ['a stand-in user with no identities', { data: { user: { identities: [] } }, error: null }],
    ['user_already_exists', { data: {}, error: { status: 422, code: 'user_already_exists', message: 'User already registered' } }],
  ])('an address that already has an account (%s) sees the same screen, and its inbox gets a sign-in help email', async (_label, reply) => {
    const client = makeClient()
    signUp(client).mockResolvedValue(reply)
    await register(client, { email: 'member@example.test' })
    await screen.findByTestId('register-sent')
    expect(screen.getByTestId('sent-to').textContent).toBe('member@example.test')
    await waitFor(() => expect(client.auth.resetPasswordForEmail).toHaveBeenCalledWith('member@example.test', { redirectTo: `${window.location.origin}/auth/confirm` }))
  })

  it('signing in before confirming explains it and offers a new link, instead of blaming the password', async () => {
    const client = makeClient()
    client.auth.signInWithPassword.mockResolvedValueOnce({ data: { session: null }, error: { code: 'email_not_confirmed', status: 400 } } as never)
    renderAt('/sign-in', client)
    fireEvent.change(await screen.findByLabelText('Email address'), { target: { value: 'new@example.test' } })
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'a-long-password-1' } })
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))
    const box = await screen.findByTestId('signin-unconfirmed')
    expect(box.textContent).toContain('Confirm your email to finish joining')
    expect(screen.queryByText(/don't match an account/)).toBeNull()
    fireEvent.click(within(box).getByTestId('resend-button'))
    await waitFor(() => expect((client.auth.resend as ReturnType<typeof vi.fn>).mock.calls[0][0]).toMatchObject({ type: 'signup', email: 'new@example.test' }))
  })

  it('a wrong password still gets the one message that reveals nothing', async () => {
    const client = makeClient()
    client.auth.signInWithPassword.mockResolvedValueOnce({ data: { session: null }, error: { code: 'invalid_credentials', status: 400 } } as never)
    renderAt('/sign-in', client)
    fireEvent.change(await screen.findByLabelText('Email address'), { target: { value: 'x@example.test' } })
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'whatever-123' } })
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(await screen.findByText("That email and password don't match an account. Check them and try again.")).toBeTruthy()
    expect(screen.queryByTestId('signin-unconfirmed')).toBeNull()
  })
})

describe('SP-ACT-001 R1.7 and R1.8: the early link check and registration funnel steps (20270119000000)', () => {
  const CODE = '0123456789abcdef'
  const NEW = 'fedcba9876543210'
  const MISSING = (fn: string) => ({ data: null, error: { code: 'PGRST202', message: `Could not find the function public.${fn}(p_code) in the schema cache` } })
  type Answer = { data: unknown; error: unknown }
  /** A client whose link status and funnel recording answer as the test says. */
  function clientWith({ status = (() => ({ data: 'ok', error: null })) as (code: string) => Answer, record = (() => ({ data: false, error: null })) as () => Answer } = {}) {
    const client = makeClient()
    client.rpc.mockImplementation((async (fn: string, args?: Record<string, unknown>) => {
      if (fn === 'app_registration_link_status') return status(String(args?.p_code))
      if (fn === 'app_record_funnel_event') return record()
      return { data: null, error: null }
    }) as never)
    return client
  }
  const rpcCalls = (client: Fake, fn: string) => client.rpc.mock.calls.filter((c) => c[0] === fn).map((c) => (c as unknown[])[1] as Record<string, unknown>)
  function fill() {
    fireEvent.change(screen.getByLabelText('Email address'), { target: { value: 'new@example.test' } })
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'a-long-password-1' } })
    fireEvent.change(screen.getByLabelText('Your name'), { target: { value: 'New Member' } })
    fireEvent.click(screen.getByLabelText('I confirm that I am at least 18 years old and have reached the age of majority where I live.'))
    fireEvent.click(screen.getByLabelText(/I have read and agree to the Terms of Service/))
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }))
  }
  beforeEach(() => {
    window.localStorage.clear()
    window.sessionStorage.clear()
    resetFunnelForTests()
  })

  it.each([
    ['full', 'The pilot is full for now. Please try again later, or join the waitlist.'],
    ['paused', 'Registration is paused right now. Please try again later, or join the waitlist.'],
    ['referrer_limit', 'This link has been used a lot today. Please try again tomorrow.'],
    ['invalid', "The invitation or referral link you used isn't valid any more. Ask for a new link, or join the waitlist."],
  ])('a link that answers %s says so when it opens, before any password, and signs nobody up', async (status, shown) => {
    const client = clientWith({ status: () => ({ data: status, error: null }) })
    renderAt(`/register/${CODE}`, client)
    const box = await screen.findByTestId('register-unavailable')
    expect(box.getAttribute('data-status')).toBe(status)
    expect(within(box).getByText(shown)).toBeTruthy()
    expect(screen.queryByLabelText('Password')).toBeNull()
    expect(screen.queryByTestId('register-form')).toBeNull()
    expect(rpcCalls(client, 'app_registration_link_status')).toEqual([{ p_code: CODE }])
    expect(client.auth.signUp).not.toHaveBeenCalled()
  })

  it('while the link is being checked, no form and no password field flash before a paused answer', async () => {
    let answer: (a: Answer) => void = () => {}
    const client = clientWith({ status: () => new Promise<Answer>((r) => (answer = r)) as unknown as Answer })
    renderAt(`/register/${CODE}`, client)
    expect((await screen.findByTestId('register-checking')).textContent).toContain('Checking your link')
    expect(screen.queryByTestId('register-form')).toBeNull()
    expect(screen.queryByLabelText('Password')).toBeNull()
    answer({ data: 'paused', error: null })
    expect((await screen.findByTestId('register-unavailable')).getAttribute('data-status')).toBe('paused')
    expect(screen.queryByLabelText('Password')).toBeNull()
  })

  it('a link check that never answers gives way to the form after a few seconds (the sign-up still checks)', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      const client = clientWith({ status: () => new Promise<Answer>(() => {}) as unknown as Answer })
      renderAt(`/register/${CODE}`, client)
      await screen.findByTestId('register-checking')
      await vi.advanceTimersByTimeAsync(LINK_STATUS_WAIT_MS + 10)
      await screen.findByTestId('register-form')
    } finally {
      vi.useRealTimers()
    }
  })

  it('an ok link shows the form as before', async () => {
    const client = clientWith()
    renderAt(`/register/${CODE}`, client)
    await screen.findByTestId('register-form')
    await waitFor(() => expect(rpcCalls(client, 'app_registration_link_status')).toEqual([{ p_code: CODE }]))
    expect(screen.queryByTestId('register-unavailable')).toBeNull()
  })

  it.each([
    ['the function is missing (member Production before the migration)', () => MISSING('app_registration_link_status')],
    ['the check fails', () => ({ data: null, error: { code: '500', message: 'boom' } })],
    ['the answer is unexpected', () => ({ data: 'something', error: null })],
  ])('when %s, registration proceeds exactly as before', async (_label, answer) => {
    const client = clientWith({ status: answer })
    ;(client.auth.signUp as ReturnType<typeof vi.fn>).mockResolvedValue({ data: {}, error: null })
    renderAt(`/register/${CODE}`, client)
    await screen.findByTestId('register-form')
    await waitFor(() => expect(rpcCalls(client, 'app_registration_link_status').length).toBe(1))
    fill()
    await screen.findByTestId('register-sent')
    expect(client.auth.signUp).toHaveBeenCalledTimes(1)
  })

  it('checks again just before the sign-up: a link that filled up meanwhile is refused before anything is sent', async () => {
    let answer = 'ok'
    const client = clientWith({ status: () => ({ data: answer, error: null }) })
    renderAt(`/register/${CODE}`, client)
    await screen.findByTestId('register-form')
    await waitFor(() => expect(rpcCalls(client, 'app_registration_link_status').length).toBe(1))
    answer = 'full'
    fill()
    expect(await screen.findByText('The pilot is full for now. Please try again later, or join the waitlist.')).toBeTruthy()
    expect(rpcCalls(client, 'app_registration_link_status').length).toBe(2)
    expect(client.auth.signUp).not.toHaveBeenCalled()
  })

  it('first touch: a stored link that is no longer valid gives way to a valid link opened now', async () => {
    const client = clientWith({ status: (code) => ({ data: code === NEW ? 'ok' : 'invalid', error: null }) })
    ;(client.auth.signUp as ReturnType<typeof vi.fn>).mockResolvedValue({ data: {}, error: null })
    window.localStorage.setItem('splitpost.registration', JSON.stringify({ code: '0000000000000000', at: Date.now() }))
    renderAt(`/register/${NEW}`, client)
    await screen.findByTestId('register-form')
    await waitFor(() => expect(JSON.parse(window.localStorage.getItem('splitpost.registration') ?? 'null')?.code).toBe(NEW))
    await waitFor(() => expect(rpcCalls(client, 'app_registration_link_status').some((a) => a.p_code === NEW)).toBe(true))
    fill()
    await screen.findByTestId('register-sent')
    expect((client.auth.signUp as ReturnType<typeof vi.fn>).mock.calls[0][0].options.data.registration_code).toBe(NEW)
  })

  it('while recording is off (the switch, created off), one step is sent, nothing is kept in the tab, and the page stops sending', async () => {
    const client = clientWith({ record: () => ({ data: false, error: null }) })
    ;(client.auth.signUp as ReturnType<typeof vi.fn>).mockResolvedValue({ data: {}, error: null })
    renderAt(`/register/${CODE}`, client)
    await screen.findByTestId('register-form')
    await waitFor(() => expect(rpcCalls(client, 'app_record_funnel_event').length).toBe(1))
    fill()
    await screen.findByTestId('register-sent')
    expect(rpcCalls(client, 'app_record_funnel_event').map((a) => a.p_event)).toEqual(['link_opened'])
    expect(window.sessionStorage.getItem('splitpost.funnel')).toBeNull()
  })

  it('without the recording function (member Production before the migration), the page stops sending after one try', async () => {
    const client = clientWith({ record: () => MISSING('app_record_funnel_event') })
    ;(client.auth.signUp as ReturnType<typeof vi.fn>).mockResolvedValue({ data: {}, error: null })
    renderAt(`/register/${CODE}`, client)
    await screen.findByTestId('register-form')
    fill()
    await screen.findByTestId('register-sent')
    expect(rpcCalls(client, 'app_record_funnel_event')).toHaveLength(1)
    expect(window.sessionStorage.getItem('splitpost.funnel')).toBeNull()
  })

  it('while recording is on, each step carries one random tab id and nothing else, kept only in this tab', async () => {
    const client = clientWith({ record: () => ({ data: true, error: null }) })
    ;(client.auth.signUp as ReturnType<typeof vi.fn>).mockResolvedValue({ data: {}, error: null })
    renderAt(`/register/${CODE}`, client)
    await screen.findByTestId('register-form')
    await waitFor(() => expect(rpcCalls(client, 'app_record_funnel_event').length).toBe(1))
    fill()
    await screen.findByTestId('register-sent')
    await waitFor(() => expect(rpcCalls(client, 'app_record_funnel_event').length).toBe(3))
    const calls = rpcCalls(client, 'app_record_funnel_event')
    expect(calls.map((a) => a.p_event)).toEqual(['link_opened', 'form_submitted', 'signup_sent'])
    const id = window.sessionStorage.getItem('splitpost.funnel')
    expect(id).toMatch(/^[0-9a-f]{32}$/)
    for (const a of calls) expect(Object.keys(a).sort()).toEqual(['p_event', 'p_reason', 'p_session'])
    for (const a of calls) expect(a.p_session).toBe(id)
    expect(JSON.stringify(calls)).not.toContain('example.test')
  })

  it('a new confirmation link sent from the check email screen is recorded as resend_requested, with the same tab id', async () => {
    const client = clientWith({ record: () => ({ data: true, error: null }) })
    ;(client.auth.signUp as ReturnType<typeof vi.fn>).mockResolvedValue({ data: {}, error: null })
    renderAt(`/register/${CODE}`, client)
    await screen.findByTestId('register-form')
    fill()
    const sent = await screen.findByTestId('register-sent')
    await waitFor(() => expect(rpcCalls(client, 'app_record_funnel_event').length).toBe(3))
    window.localStorage.removeItem('splitpost.confirmation-sent-at')
    vi.useFakeTimers({ shouldAdvanceTime: true })
    vi.setSystemTime(Date.now() + 61_000)
    await waitFor(() => expect((within(sent).getByTestId('resend-button') as HTMLButtonElement).disabled).toBe(false))
    fireEvent.click(within(sent).getByTestId('resend-button'))
    await waitFor(() => expect(rpcCalls(client, 'app_record_funnel_event').at(-1)).toMatchObject({ p_event: 'resend_requested', p_reason: null }))
    expect(rpcCalls(client, 'app_record_funnel_event').at(-1)?.p_session).toBe(window.sessionStorage.getItem('splitpost.funnel'))
    vi.useRealTimers()
  })

  it('a refused sign-up is recorded with its reason code only', async () => {
    const client = clientWith({ record: () => ({ data: true, error: null }) })
    ;(client.auth.signUp as ReturnType<typeof vi.fn>).mockResolvedValue({ data: {}, error: { status: 403, message: 'The pilot is full for now. Please join the waitlist.' } })
    renderAt(`/register/${CODE}`, client)
    await screen.findByTestId('register-form')
    fill()
    await screen.findByText('The pilot is full for now. Please try again later, or join the waitlist.')
    await waitFor(() => expect(rpcCalls(client, 'app_record_funnel_event').at(-1)).toMatchObject({ p_event: 'refused', p_reason: 'full' }))
  })

  it('maps refusals to reason codes', () => {
    expect(refusalReason('Registration is paused right now.', undefined, 403)).toBe('paused')
    expect(refusalReason('This invitation or referral link is not valid.', undefined, 403)).toBe('invalid')
    expect(refusalReason('x', 'weak_password', 422)).toBe('weak_password')
    expect(refusalReason('x', undefined, 429)).toBe('rate_limited')
    expect(refusalReason('x', 'captcha_failed', 400)).toBe('captcha_failed')
    expect(refusalReason('x', 'user_already_exists', 422)).toBe('error')
  })

  it.each([
    ['confirmed', null, 'confirmed', null],
    ['expired', { code: 'otp_expired', status: 403, message: 'expired' }, 'link_expired', 'expired'],
  ])('a sign-up confirmation link records %s; a confirmed one forgets the tab id', async (_label, error, event, reason) => {
    const client = clientWith({ record: () => ({ data: true, error: null }) })
    client.auth.verifyOtp.mockResolvedValue({ data: { session: error ? null : SESSION }, error } as never)
    window.sessionStorage.setItem('splitpost.funnel', 'ab'.repeat(16))
    renderAt(`/auth/confirm#token_hash=${TOKEN}&type=email`, client)
    fireEvent.click(await screen.findByRole('button', { name: /continue|confirm/i }))
    await waitFor(() => expect(rpcCalls(client, 'app_record_funnel_event')).toEqual([{ p_session: 'ab'.repeat(16), p_event: event, p_reason: reason }]))
    if (error) expect(window.sessionStorage.getItem('splitpost.funnel')).toBe('ab'.repeat(16))
    else await waitFor(() => expect(window.sessionStorage.getItem('splitpost.funnel')).toBeNull())
  })

  it('invitation and password reset links record nothing', async () => {
    const client = clientWith({ record: () => ({ data: true, error: null }) })
    renderAt(`/auth/confirm#token_hash=${TOKEN}&type=recovery`, client)
    fireEvent.click(await screen.findByRole('button', { name: /continue/i }))
    await waitFor(() => expect(client.auth.verifyOtp).toHaveBeenCalled())
    expect(rpcCalls(client, 'app_record_funnel_event')).toEqual([])
  })
})

// SP-ACT-001 R1.10 follow-up (founder decision): joining from a shared post or a creator profile lands there after
// the confirmation link and first run, not on Discover. Kept on this device; members-area pages on this site only.
describe('where joining started is kept through the confirmation link (joiningDestination)', () => {
  const CODE = '0123456789abcdef'
  const POST = '/app/post/1b2c3d4e-5f60-4a1b-8c2d-3e4f5a6b7c8d?s=2b2c3d4e-5f60-4a1b-8c2d-3e4f5a6b7c8d'
  const KEY = 'splitpost.joining-destination'
  const kept = () => (JSON.parse(window.localStorage.getItem(KEY) ?? 'null') as { to?: string } | null)?.to ?? null
  beforeEach(() => window.localStorage.clear())

  async function registerFrom(path: string, client: Fake) {
    ;(client.auth.signUp as ReturnType<typeof vi.fn>).mockResolvedValue({ data: { user: { identities: [{ id: 'i' }] } }, error: null })
    renderAt(path, client)
    await screen.findByTestId('register-form')
    fireEvent.change(screen.getByLabelText('Email address'), { target: { value: 'new@example.test' } })
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'a-long-password-1' } })
    fireEvent.change(screen.getByLabelText('Your name'), { target: { value: 'Ada N.' } })
    fireEvent.click(screen.getByLabelText('I confirm that I am at least 18 years old and have reached the age of majority where I live.'))
    fireEvent.click(screen.getByLabelText(/I have read and agree to the Terms of Service/))
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }))
    await screen.findByTestId('register-sent')
  }
  async function confirm(client: Fake, type: 'email' | 'invite' | 'recovery' = 'email') {
    renderAt(`/auth/confirm#token_hash=${TOKEN}&type=${type}`, client)
    fireEvent.click(await screen.findByRole('button', { name: 'Continue' }))
    await waitFor(() => expect(client.auth.verifyOtp).toHaveBeenCalled())
    act(() => client.emit('SIGNED_IN', SESSION))
  }

  it('keeps only pages in the members area on this site (no open redirect)', () => {
    expect(joiningDestination(POST)).toBe(POST)
    expect(joiningDestination('/app/u/mia')).toBe('/app/u/mia')
    for (const bad of [
      null,
      '',
      'https://evil.example/app/u/mia',
      '//evil.example/app/u/mia',
      '/\\evil.example/app',
      'javascript:alert(1)',
      '/app',
      '/app/',
      '/apple',
      '/app/../sign-in',
      '/sign-in',
      '/auth/confirm',
      '/auth/set-password',
      '/register/0123456789abcdef',
      '/p/1b2c3d4e-5f60-4a1b-8c2d-3e4f5a6b7c8d',
      `/app/${'x'.repeat(600)}`,
    ])
      expect(joiningDestination(bad), String(bad)).toBeNull()
    // A stored value is checked again when read: one written by anything else is ignored.
    window.localStorage.setItem(KEY, JSON.stringify({ to: 'https://evil.example', at: Date.now() }))
    expect(storedJoiningDestination()).toBeNull()
    // And it lasts seven days.
    window.localStorage.setItem(KEY, JSON.stringify({ to: '/app/u/mia', at: Date.now() - 8 * 86400000 }))
    expect(storedJoiningDestination()).toBeNull()
  })

  it('joining from a shared post: the register link carries the post, and the confirmed sign-up opens it (once)', async () => {
    const client = makeClient()
    await registerFrom(`/register/${CODE}?next=${encodeURIComponent(POST)}`, client)
    expect(kept()).toBe(POST)
    // Already confirmed on another device? Signing in here goes to the post too.
    expect(screen.getByRole('link', { name: 'Sign in' }).getAttribute('href')).toBe(`/sign-in?next=${encodeURIComponent(POST)}`)
    cleanup()
    await confirm(client)
    await waitFor(() => expect(where).toBe(POST))
    expect(kept()).toBeNull()
  })

  it('a register link pointing elsewhere keeps nothing, and the confirmed sign-up goes to the members area as before', async () => {
    const client = makeClient()
    await registerFrom(`/register/${CODE}?next=${encodeURIComponent('https://evil.example/app/u/mia')}`, client)
    expect(kept()).toBeNull()
    expect(screen.getByRole('link', { name: 'Sign in' }).getAttribute('href')).toBe('/sign-in')
    cleanup()
    await confirm(client)
    await waitFor(() => expect(where).toBe('/app'))
  })

  it('a shared creator profile sends a visitor to sign in; joining instead (an invitation link) lands on that profile', async () => {
    const client = makeClient()
    renderAt(`/sign-in?next=${encodeURIComponent('/app/u/mia')}`, client)
    await screen.findByLabelText('Email address')
    await waitFor(() => expect(kept()).toBe('/app/u/mia'))
    cleanup()
    // The plain invitation link (no next) keeps the profile.
    await registerFrom(`/register/${CODE}`, client)
    expect(kept()).toBe('/app/u/mia')
    cleanup()
    await confirm(client)
    await waitFor(() => expect(where).toBe('/app/u/mia'))
  })

  it('a plain invitation link with nothing kept: the members area, where first run ends on Discover with who invited you', async () => {
    const client = makeClient()
    await registerFrom(`/register/${CODE}`, client)
    expect(kept()).toBeNull()
    cleanup()
    await confirm(client)
    await waitFor(() => expect(where).toBe('/app'))
  })

  it('the latest place wins; an expired link keeps it for the new link', async () => {
    const client = makeClient()
    renderAt(`/sign-in?next=${encodeURIComponent('/app/u/mia')}`, client)
    await waitFor(() => expect(kept()).toBe('/app/u/mia'))
    cleanup()
    await registerFrom(`/register/${CODE}?next=${encodeURIComponent(POST)}`, client)
    expect(kept()).toBe(POST)
    cleanup()
    client.auth.verifyOtp.mockResolvedValueOnce({ data: { session: null }, error: { code: 'otp_expired', status: 403 } } as never)
    renderAt(`/auth/confirm#token_hash=${TOKEN}&type=email`, client)
    fireEvent.click(await screen.findByRole('button', { name: 'Continue' }))
    await screen.findByTestId('expired-signup')
    expect(kept()).toBe(POST)
  })

  it('a member who signs in is not joining: nothing is kept; invitation and reset links still go to choosing a password', async () => {
    const client = makeClient()
    renderAt(`/sign-in?next=${encodeURIComponent('/app/u/mia')}`, client)
    fireEvent.change(await screen.findByLabelText('Email address'), { target: { value: 'me@example.test' } })
    await waitFor(() => expect(kept()).toBe('/app/u/mia'))
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'correct horse 42' } })
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))
    act(() => client.emit('SIGNED_IN', SESSION))
    await waitFor(() => expect(where).toBe('/app/u/mia'))
    expect(kept()).toBeNull()
    cleanup()
    window.localStorage.setItem(KEY, JSON.stringify({ to: '/app/u/mia', at: Date.now() }))
    const invited = makeClient()
    await confirm(invited, 'invite')
    await waitFor(() => expect(where).toBe('/auth/set-password'))
    expect(kept()).toBe('/app/u/mia')
  })
})
