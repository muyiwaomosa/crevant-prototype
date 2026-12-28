// @vitest-environment jsdom
// A member app build on a Preview address (here jsdom's localhost, standing in
// for splitpost-app-git-….vercel.app): the real onMemberAppHost() is used, not
// a mock, and only the member pages are shown, exactly as on app.splitpost.ca.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'

vi.mock('../build-flags', async (importOriginal) => ({ ...(await importOriginal<typeof import('../build-flags')>()), MEMBER_APP_BUILD: true }))

import { AuthProvider } from '../auth/AuthProvider'
import { PublicRoutes } from './PublicApp'
import { onMemberAppHost } from './member-host'

function makeClient() {
  const maybeSingle = vi.fn(async () => ({ data: null, error: null }))
  return {
    auth: {
      getSession: vi.fn(async () => ({ data: { session: null }, error: null })),
      onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })),
      verifyOtp: vi.fn(),
      updateUser: vi.fn(),
      signInWithPassword: vi.fn(async () => ({ data: { session: null }, error: null })),
      resetPasswordForEmail: vi.fn(),
      signOut: vi.fn(async () => ({ error: null })),
      signUp: vi.fn(),
      signInWithOtp: vi.fn(),
    },
    from: vi.fn(() => ({ select: vi.fn(() => ({ eq: vi.fn(() => ({ maybeSingle })) })) })),
    rpc: vi.fn(async () => ({ data: [], error: null })),
  }
}

let where = ''
function WhereAmI() {
  const l = useLocation()
  where = l.pathname + l.search
  return null
}
function GoTo({ to }: { to: string }) {
  const navigate = useNavigate()
  return (
    <button type="button" data-testid={`go-${to}`} onClick={() => navigate(to)}>
      go
    </button>
  )
}
function renderAt(path: string, extra: string[] = []) {
  return render(
    <AuthProvider client={makeClient() as unknown as SupabaseClient}>
      <MemoryRouter initialEntries={[path]}>
        <PublicRoutes />
        <WhereAmI />
        {extra.map((to) => (
          <GoTo key={to} to={to} />
        ))}
      </MemoryRouter>
    </AuthProvider>,
  )
}
const text = () => (document.body.textContent || '').replace(/\s+/g, ' ')
// "Get your split" is not here: since the founder decision of Dec 15 Sign in itself carries the brand line.
const PUBLIC = /Join the Waitlist|Waitlist Opens Soon|Discover Splitpost|Every Post\. A Better Split/

beforeEach(() => {
  where = ''
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo
})
afterEach(() => {
  cleanup()
  window.localStorage.removeItem('splitpost.design-v3-seen')
})

// v8.3 (founder-approved Dec 26): signed out, the members area's front door (/app) shows Welcome while the v8 look
// shows (the default); on a device whose members area last saw design_v3 off it is Sign in, as before. Both are tested.
const LOOKS = ['v8', 'classic'] as const
let look: (typeof LOOKS)[number] = 'v8'
function setLook(l: (typeof LOOKS)[number]) {
  look = l
  if (l === 'classic') window.localStorage.setItem('splitpost.design-v3-seen', 'off')
  else window.localStorage.removeItem('splitpost.design-v3-seen')
}
async function frontDoor() {
  if (look === 'classic') {
    await waitFor(() => expect(where).toBe('/sign-in?next=%2Fapp'))
    expect(screen.queryByTestId('auth-v8-welcome')).toBeNull()
    return
  }
  await waitFor(() => expect(where).toBe('/app'))
  expect(await screen.findByTestId('auth-v8-welcome')).toBeTruthy()
  expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Post. React. Split 50/50.')
  expect(screen.getByRole('link', { name: 'Sign in' }).getAttribute('href')).toBe('/sign-in')
}

describe('a member app build on a Preview address', () => {
  it('is recognised as the member app, though the address is not app.splitpost.ca', () => {
    expect(window.location.hostname).not.toBe('app.splitpost.ca')
    expect(onMemberAppHost()).toBe(true)
  })

  for (const l of LOOKS)
    for (const path of ['/', '/join', '/join/creator', '/pilot-access', '/request-invite', '/no-such-page']) {
      it(`${l}: ${path} goes to /app, then ${l === 'v8' ? 'Welcome' : 'sign in'}: no public page`, async () => {
        setLook(l)
        renderAt(path)
        await frontDoor()
        expect(text()).not.toMatch(PUBLIC)
        // Sign in is the approved Join screen's layout (SP-UX-001 A2), Welcome its own screen: no site header.
        if (l === 'classic') expect(screen.getByTestId('auth-layout')).toBeTruthy()
        expect(screen.queryByTestId('member-host-header')).toBeNull()
      })
    }

  for (const l of LOOKS)
    it(`${l}: client-side navigation to a public page lands on ${l === 'v8' ? 'Welcome' : 'sign in'} instead`, async () => {
      setLook(l)
      renderAt('/privacy', ['/', '/join'])
      for (const to of ['/', '/join']) {
        await act(async () => fireEvent.click(screen.getByTestId(`go-${to}`)))
        await frontDoor()
        expect(text(), to).not.toMatch(PUBLIC)
      }
    })

  it('links only to member pages, the privacy notice and the labelled public website link', async () => {
    renderAt('/sign-in')
    await screen.findByRole('heading', { level: 1 })
    for (const a of document.querySelectorAll('a')) {
      expect(['/app', '/sign-in', '/register', '/forgot-password', '/privacy', '/terms', '/member-privacy', '/community-standards', '/rewards-rules', 'https://www.splitpost.ca', 'https://www.splitpost.ca/join', '#main']).toContain(a.getAttribute('href'))
    }
    expect(screen.getByTestId('public-site-link').getAttribute('href')).toBe('https://www.splitpost.ca')
  })
})
