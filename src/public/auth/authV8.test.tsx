// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import { AuthProvider } from '../../auth/AuthProvider'
import { AuthLayout } from './AuthLayout'
import { SignInPage, PILOT_DISCLOSURE } from './SignInPage'
import { AuthCard } from './AuthUi'
import { resetThemeForTests } from '../../app/theme'
import { DESIGN_V3_SEEN_KEY, authV8On, rememberDesignV3 } from './authV8'
import { AuthV8Welcome, WELCOME_NOTE, WELCOME_SUB } from './AuthV8Frame'

const client = {
  auth: {
    getSession: async () => ({ data: { session: null }, error: null }),
    onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
  },
} as unknown as SupabaseClient

function signIn() {
  return render(
    <AuthProvider client={client}>
      <MemoryRouter initialEntries={['/sign-in']}>
        <Routes>
          <Route element={<AuthLayout links={<a href="/privacy">Privacy</a>} />}>
            <Route path="sign-in" element={<SignInPage />} />
          </Route>
        </Routes>
      </MemoryRouter>
    </AuthProvider>,
  )
}

afterEach(() => {
  cleanup()
  window.localStorage.clear()
  resetThemeForTests()
})

describe('v8.3 account screens: when the v8 look shows', () => {
  it('is on by default and follows what the members area last saw of design_v3 on this device', () => {
    expect(authV8On()).toBe(true)
    rememberDesignV3(false)
    expect(window.localStorage.getItem(DESIGN_V3_SEEN_KEY)).toBe('off')
    expect(authV8On()).toBe(false)
    rememberDesignV3(true)
    expect(authV8On()).toBe(true)
  })
})

describe('v8.3 account screens: Sign in', () => {
  it('draws the v8 frame with the approved promise, the form and the pilot disclosure word for word', async () => {
    signIn()
    expect(await screen.findByLabelText('Email address')).toBeTruthy()
    expect(screen.getByTestId('auth-v8').getAttribute('data-skin')).toBe('light')
    expect(screen.getByTestId('signin-headline').textContent).toBe("Don't just post.Get your split.")
    expect(document.body.textContent).toContain('Create what you love. Connect with people who value it. Be rewarded for the connections you build.')
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Sign in')
    expect(screen.getByTestId('signin-disclosure').textContent).toBe(PILOT_DISCLOSURE)
    expect(PILOT_DISCLOSURE).toContain('Simulated earnings are a calculation, not money.')
    // One main landmark; the collage is decorative.
    expect(document.querySelectorAll('main')).toHaveLength(1)
    for (const c of document.querySelectorAll('.av8-collage')) expect(c.getAttribute('aria-hidden')).toBe('true')
    expect(screen.getByTestId('auth-links').textContent).toBe('Privacy')
  })

  it('follows the dark skin the member chose on this device', async () => {
    window.localStorage.setItem('splitpost.theme', 'dark')
    resetThemeForTests()
    signIn()
    await screen.findByLabelText('Email address')
    expect(screen.getByTestId('auth-v8').getAttribute('data-skin')).toBe('dark')
  })

  it('is the classic screen on a device whose members area last saw design_v3 off', async () => {
    rememberDesignV3(false)
    signIn()
    expect(await screen.findByLabelText('Email address')).toBeTruthy()
    expect(screen.queryByTestId('auth-v8')).toBeNull()
    expect(screen.getByTestId('auth-screen').getAttribute('data-variant')).toBe('promise')
    expect(screen.getByTestId('signin-headline').textContent).toBe("Don't just post.Get your split.")
  })
})

describe('v8.3 setup screens: an AuthCard outside the account layout', () => {
  it('brings its own compact v8 frame, with the title as the one heading', () => {
    render(
      <MemoryRouter>
        <AuthCard title="One quick check" intro={<p>The Splitpost pilot is for adults only.</p>}>
          <p>Body</p>
        </AuthCard>
      </MemoryRouter>,
    )
    expect(screen.getByTestId('auth-v8').getAttribute('data-compact')).toBe('true')
    expect(screen.getByTestId('auth-screen').getAttribute('data-look')).toBe('v8')
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('One quick check')
  })

  it('is the classic card when design_v3 was last seen off', () => {
    rememberDesignV3(false)
    render(
      <MemoryRouter>
        <AuthCard title="One quick check">
          <p>Body</p>
        </AuthCard>
      </MemoryRouter>,
    )
    expect(screen.queryByTestId('auth-v8')).toBeNull()
    expect(screen.getByTestId('auth-screen').getAttribute('data-look')).toBeNull()
  })
})

// The text pairs authV8.css uses, each at least 4.5:1 (WCAG AA for body text).
const hex = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255)
const lum = (h: string) => {
  const [r, g, b] = hex(h).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
const ratio = (a: string, b: string) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p)
  return (x + 0.05) / (y + 0.05)
}
const PAIRS: [string, string, string][] = [
  ['light ink on ground', '#101a36', '#ffffff'],
  ['light secondary on ground', '#4a5270', '#ffffff'],
  ['light secondary on the soft pill', '#4a5270', '#f1f3f8'],
  ['light ink on the soft pill', '#101a36', '#f1f3f8'],
  ['light link on card', '#2447a6', '#ffffff'],
  ['light accent headline line', '#3b46a0', '#ffffff'],
  ['light primary pill', '#ffffff', '#3b46a0'],
  ['light success text', '#0e5144', '#e3f3ef'],
  ['light error text', '#9b2412', '#fdecea'],
  ['dark ink on ground', '#ffffff', '#161a34'],
  ['dark secondary on ground', '#c3d2ec', '#161a34'],
  ['dark secondary on card', '#c3d2ec', '#20264a'],
  ['dark link on card', '#ffd166', '#20264a'],
  ['dark link on ground', '#ffd166', '#161a34'],
  ['dark accent headline line (seafoam)', '#a8d9cf', '#161a34'],
  ['dark primary pill', '#101a36', '#ffffff'],
  ['dark soft pill', '#ffffff', '#32354d'],
  ['word tile: white on cobalt (lightest of its gradient)', '#ffffff', '#5059a9'],
  ['word tile: navy on saffron', '#101a36', '#f5c542'],
  ['welcome eyebrow: navy on seafoam', '#101a36', '#a8d9cf'],
  ['interests light: step', '#a8361a', '#ffffff'],
  ['interests dark: step', '#ffb199', '#243461'],
  ['interests dark: ink2', '#d2dbef', '#243461'],
  ['interest bar: white on cobalt', '#ffffff', '#3b46a0'],
  ['interest bar: white on violet', '#ffffff', '#6d5bd0'],
  ['interest bar: white on navy cobalt', '#ffffff', '#2b3b8f'],
  ['interest bar: navy on coral', '#101a36', '#ef7f5f'],
  ['interest bar: navy on saffron', '#101a36', '#f5c542'],
  ['interest bar: navy on seafoam', '#101a36', '#a8d9cf'],
  ['interest bar dark: navy on amber', '#101a36', '#e0a24a'],
  ['interest bar dark: navy on green', '#101a36', '#8cc79a'],
  ['interest bar dark: navy on orange', '#101a36', '#f09a6b'],
  ['interest bar dark: navy on sky', '#101a36', '#9cc7ef'],
]

describe('v8.3 contrast', () => {
  it.each(PAIRS)('%s is AA', (_name, fg, bg) => {
    expect(ratio(fg, bg)).toBeGreaterThanOrEqual(4.5)
  })
})

describe('v8.3 Welcome (the concept board, founder-chosen wording Dec 26)', () => {
  it('shows the headline as the one heading, the line, Create account (to registration), Sign in and the note', () => {
    render(
      <MemoryRouter>
        <AuthV8Welcome />
      </MemoryRouter>,
    )
    const h1 = screen.getByRole('heading', { level: 1 })
    expect(h1.textContent).toBe('Post. React. Split 50/50.')
    expect(screen.getAllByRole('heading')).toHaveLength(1)
    expect(screen.getByText(WELCOME_SUB)).toBeTruthy()
    expect(screen.getByText(WELCOME_NOTE)).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Create account' }).getAttribute('href')).toBe('/register')
    expect(screen.getByRole('link', { name: 'Sign in' }).getAttribute('href')).toBe('/sign-in')
    expect(screen.getAllByRole('main')).toHaveLength(1)
  })

  it('draws the collage as decoration only, from the licensed landing photos, never the tour people', () => {
    const { container } = render(
      <MemoryRouter>
        <AuthV8Welcome />
      </MemoryRouter>,
    )
    const collage = container.querySelector('.av8-collage')!
    expect(collage.getAttribute('aria-hidden')).toBe('true')
    const imgs = [...collage.querySelectorAll('img')]
    expect(imgs.length).toBeGreaterThan(6)
    for (const img of imgs) {
      expect(img.getAttribute('alt')).toBe('')
      expect(img.getAttribute('src')).toMatch(/^\/media\/landing\/photos\//)
    }
    expect(collage.textContent).toContain('Split 50/50')
    expect(collage.textContent).toContain('React')
  })
})
