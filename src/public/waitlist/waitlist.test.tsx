// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { PublicLayout } from '../PublicLayout'
import { readAcquisition, readWaitlistConfig } from './config'
import { WaitlistForm } from './WaitlistForm'
import * as application from './application'
import { JoinPage } from '../JoinPage'
import type { MountTurnstile } from './turnstile'
import type { ApprovedNotice } from '../privacy/notice'

// A stand-in approved notice for these tests only. The repository has none.
const NOTICE: ApprovedNotice = { version: 'notice-2026-11', effectiveDate: '2026-11-15', Body: () => null }

afterEach(cleanup)

const ENV = {
  VITE_WAITLIST_FORM_ENABLED: 'true',
  VITE_TURNSTILE_SITE_KEY: '0x4AAAAAAAtest',
  VITE_PRIVACY_NOTICE_URL: '/privacy',
  VITE_PRIVACY_NOTICE_VERSION: 'notice-2026-11',
  VITE_WAITLIST_ENDPOINT: 'https://kpudeppgokpjhvaqrprn.supabase.co/functions/v1/join-waitlist',
}

describe('waitlist switch (browser)', () => {
  it('is off unless every setting is present and the flag is exactly "true"', () => {
    expect(readWaitlistConfig({})).toBeNull()
    expect(readWaitlistConfig({ ...ENV, VITE_WAITLIST_FORM_ENABLED: 'TRUE' }, NOTICE)).toBeNull()
    expect(readWaitlistConfig({ ...ENV, VITE_WAITLIST_FORM_ENABLED: '1' }, NOTICE)).toBeNull()
    for (const k of ['VITE_TURNSTILE_SITE_KEY', 'VITE_PRIVACY_NOTICE_URL', 'VITE_PRIVACY_NOTICE_VERSION', 'VITE_WAITLIST_ENDPOINT']) {
      expect(readWaitlistConfig({ ...ENV, [k]: '' }, NOTICE), k).toBeNull()
    }
    expect(readWaitlistConfig({ ...ENV, VITE_PRIVACY_NOTICE_VERSION: 'Draft 1' }, NOTICE)).toBeNull()
    expect(readWaitlistConfig({ ...ENV, VITE_PRIVACY_NOTICE_URL: 'javascript:alert(1)' })).toBeNull()
    for (const bad of [
      'http://kpudeppgokpjhvaqrprn.supabase.co/functions/v1/join-waitlist',
      'https://kpudeppgokpjhvaqrprn.supabase.co/rest/v1/rpc/anything',
      'https://kpudeppgokpjhvaqrprn.supabase.co/functions/v1/other',
      'https://evil.example/functions/v1/join-waitlist',
      'https://kpudeppgokpjhvaqrprn.supabase.co.evil.example/functions/v1/join-waitlist',
    ]) {
      expect(readWaitlistConfig({ ...ENV, VITE_WAITLIST_ENDPOINT: bad }, NOTICE), bad).toBeNull()
    }
    expect(readWaitlistConfig({ ...ENV, VITE_WAITLIST_ENDPOINT: 'http://127.0.0.1:54321/functions/v1/join-waitlist' }, NOTICE)).not.toBeNull()
    expect(readWaitlistConfig(ENV, NOTICE)).toEqual({
      endpoint: 'https://kpudeppgokpjhvaqrprn.supabase.co/functions/v1/join-waitlist',
      turnstileSiteKey: '0x4AAAAAAAtest',
      noticeUrl: '/privacy',
      noticeVersion: 'notice-2026-11',
    })
  })

  it('stays off without an approved privacy notice, with a different version, or anywhere but /privacy', () => {
    expect(readWaitlistConfig(ENV, null)).toBeNull()
    expect(readWaitlistConfig(ENV)).toBeNull()
    expect(readWaitlistConfig(ENV, { ...NOTICE, version: 'notice-2026-12' })).toBeNull()
    expect(readWaitlistConfig({ ...ENV, VITE_PRIVACY_NOTICE_URL: 'https://example.com/privacy' }, NOTICE)).toBeNull()
    expect(readWaitlistConfig({ ...ENV, VITE_PRIVACY_NOTICE_URL: '/privacy-test' }, NOTICE)).toBeNull()
    expect(readWaitlistConfig(ENV, NOTICE)).not.toBeNull()
  })

  it('this build has the form switched off', () => {
    expect(readWaitlistConfig(import.meta.env as unknown as Record<string, unknown>)).toBeNull()
  })

  it('/join shows no form, input or Turnstile script while off', () => {
    const { container } = render(
      <MemoryRouter>
        <JoinPage env={{}} />
      </MemoryRouter>,
    )
    expect(container.querySelector('form, input, select, textarea')).toBeNull()
    expect(screen.getByText("You can't sign up just yet.")).toBeTruthy()
    expect(document.querySelector('script[src*="challenges.cloudflare.com"]')).toBeNull()
  })

  it('reads the acquisition channel and a creator code separately, and only when well formed', () => {
    expect(readAcquisition('?src=Instagram&c=launch_1')).toEqual({ source: 'instagram', creatorRef: null })
    expect(readAcquisition('?src=<script>')).toEqual({ source: null, creatorRef: null })
    expect(readAcquisition('?src=ig_bio&ref=0123456789ABCDEF0123')).toEqual({ source: 'ig_bio', creatorRef: '0123456789abcdef0123' })
    for (const bad of ['?ref=priya', '?ref=0123456789abcdef012', '?ref=0123456789abcdef0123x', '?ref=../../admin']) {
      expect(readAcquisition(bad).creatorRef, bad).toBeNull()
    }
  })
})

describe('waitlist form', () => {
  const config = readWaitlistConfig(ENV, NOTICE)!
  let widgetReset = vi.fn()
  const mount: MountTurnstile = async (_el, _key, onToken) => {
    widgetReset = vi.fn()
    setTimeout(() => onToken('turnstile-token'), 0)
    return { reset: widgetReset, remove: vi.fn() }
  }
  const respond = (status: string, code = 200) => vi.fn(async () => new Response(JSON.stringify({ status }), { status: code }))
  const setup = (fetchImpl = respond('ok'), search = '?src=newsletter') => {
    render(
      <MemoryRouter>
        <WaitlistForm config={config} mount={mount} fetchImpl={fetchImpl as unknown as typeof fetch} search={search} />
      </MemoryRouter>,
    )
    return fetchImpl
  }
  // Every required answer, as a supporter (no creator questions).
  const fillRequired = () => {
    fireEvent.change(screen.getByLabelText('Email address'), { target: { value: 'maya@example.com' } })
    fireEvent.change(screen.getByLabelText('Country'), { target: { value: 'CA' } })
    fireEvent.click(screen.getByLabelText('Primarily discovering and supporting creators'))
    fireEvent.click(screen.getByLabelText('Music'))
    fireEvent.change(screen.getByLabelText('Why would you like to join the pilot?'), { target: { value: 'I want to back the musicians I love.' } })
    fireEvent.click(within(screen.getByTestId('waitlist-feedback')).getByLabelText('Yes'))
    fireEvent.click(screen.getByLabelText("I'm 18 or older."))
    fireEvent.click(screen.getByLabelText(/I agree that Splitpost can store these details/))
  }
  const sentBody = (f: ReturnType<typeof respond>) => JSON.parse((f.mock.calls[0] as unknown as [string, RequestInit])[1].body as string)
  const submit = () => fireEvent.click(screen.getByRole('button', { name: 'Join the Waitlist' }))
  // Let the (fake) security check hand over its token.
  const tokenReady = () => act(() => new Promise((r) => setTimeout(r, 20)))

  it('requires every application answer, 18+ and waitlist consent, and sends nothing until they are given', async () => {
    const f = setup()
    await waitFor(() => expect(screen.getByTestId('turnstile')).toBeTruthy())
    submit()
    for (const message of [
      'Please enter a valid email address.',
      'Please choose your country.',
      'Please choose how you see yourself using Splitpost.',
      'Please choose at least one.',
      'Please tell us in a sentence or two.',
      'Please choose an answer.',
      "Please confirm you're 18 or older.",
      'Please agree so we can contact you about the pilot.',
    ]) {
      expect(screen.getByText(message), message).toBeTruthy()
    }
    expect(f).not.toHaveBeenCalled()
  })

  it('ties each error to its question for assistive technology, and moves focus to the first one', async () => {
    setup()
    await tokenReady()
    submit()
    const email = screen.getByLabelText('Email address')
    expect(email.getAttribute('aria-invalid')).toBe('true')
    expect(email.getAttribute('aria-describedby')).toContain('wl-email-error')
    expect(document.getElementById('wl-email-error')?.textContent).toBe('Please enter a valid email address.')
    expect(screen.getByLabelText('Country').getAttribute('aria-describedby')).toContain('wl-country-error')
    expect(screen.getByLabelText('Why would you like to join the pilot?').getAttribute('aria-describedby')).toContain('wl-motivation-error')
    await waitFor(() => expect(document.activeElement).toBe(email))
    // Every visible control has an accessible name.
    for (const el of document.querySelectorAll<HTMLElement>('form input:not([tabindex="-1"]), form select, form textarea')) {
      const labelled = el.id ? document.querySelector(`label[for="${el.id}"]`) : null
      expect(labelled ?? el.closest('label'), el.outerHTML.slice(0, 80)).not.toBeNull()
    }
  })

  it('shows the founder-approved heading and subline on the form', () => {
    setup()
    expect(screen.getByRole('heading', { level: 2, name: 'Be among the first to experience Splitpost.' })).toBeTruthy()
    expect(screen.getByText('Join a community where meaningful participation is rewarded.')).toBeTruthy()
    expect(screen.getByRole('form', { name: 'Be among the first to experience Splitpost.' })).toBeTruthy()
  })

  it('offers no marketing consent until email addresses can be verified', () => {
    setup()
    expect(screen.queryByLabelText(/updates about Splitpost/)).toBeNull()
    expect(screen.getAllByRole('checkbox').map((c) => c.closest('label')?.textContent)).not.toContainEqual(expect.stringMatching(/market|updates|news/i))
    expect(screen.getByRole('link', { name: 'privacy notice' }).getAttribute('href')).toBe('/privacy')
  })

  it('asks the creator questions only of someone creating, both, or exploring, and requires them only for the first two', async () => {
    const f = setup()
    expect(screen.queryByTestId('waitlist-creator')).toBeNull()
    fireEvent.click(screen.getByLabelText('Primarily discovering and supporting creators'))
    expect(screen.queryByTestId('waitlist-creator')).toBeNull()
    for (const choice of ['Primarily creating content', 'Both creating and supporting creators']) {
      fireEvent.click(screen.getByLabelText(choice))
      const creator = screen.getByTestId('waitlist-creator')
      expect(within(creator).getByLabelText('Primary platform')).toBeTruthy()
      expect(within(creator).getByLabelText('Audience size')).toBeTruthy()
      expect(within(creator).getByLabelText('How often do you publish?')).toBeTruthy()
      expect(within(creator).getByLabelText(/Public profile link/).getAttribute('type')).toBe('url')
    }
    submit()
    expect(screen.getByText('Please choose your primary platform.')).toBeTruthy()
    expect(screen.getByText('Please choose your audience size.')).toBeTruthy()
    expect(screen.getByText('Please choose how often you publish.')).toBeTruthy()
    fireEvent.click(screen.getByLabelText('Exploring becoming a creator'))
    expect(within(screen.getByTestId('waitlist-creator')).getByLabelText(/Primary platform\s*Optional/)).toBeTruthy()
    submit()
    expect(screen.queryByText('Please choose your primary platform.')).toBeNull()
    expect(f).not.toHaveBeenCalled()
  })

  it('offers the approved audience bands, the member topics without faith, and every country by name', () => {
    setup()
    fireEvent.click(screen.getByLabelText('Primarily creating content'))
    const bands = [...(screen.getByLabelText('Audience size') as HTMLSelectElement).options].slice(1).map((o) => o.textContent)
    expect(bands).toEqual(['Under 1,000', '1,000 to 4,999', '5,000 to 9,999', '10,000 to 49,999', '50,000 to 99,999', '100,000 to 499,999', '500,000 or more'])
    expect(screen.queryByLabelText(/Faith/)).toBeNull()
    expect(screen.getByLabelText('Food & cooking')).toBeTruthy()
    const countries = [...(screen.getByLabelText('Country') as HTMLSelectElement).options].slice(1)
    expect(countries).toHaveLength(249)
    expect(countries.find((o) => o.value === 'CA')?.textContent).toBe('Canada')
    // Nothing is chosen for the visitor: the country starts empty.
    expect((screen.getByLabelText('Country') as HTMLSelectElement).value).toBe('')
  })

  it('refuses a profile link that is not a full https link, and a motivation over 280 characters or with markup', async () => {
    const f = setup()
    fillRequired()
    fireEvent.click(screen.getByLabelText('Exploring becoming a creator'))
    fireEvent.change(screen.getByLabelText(/Public profile link/), { target: { value: 'http://example.com/me' } })
    fireEvent.change(screen.getByLabelText('Why would you like to join the pilot?'), { target: { value: 'x'.repeat(281) } })
    await tokenReady()
    submit()
    expect(screen.getByText('Please enter a full https:// link to your public profile, or leave it empty.')).toBeTruthy()
    expect(screen.getByText('Please keep it to 280 characters of plain text (no < or >).')).toBeTruthy()
    expect(screen.getByText('281 of 280 characters')).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Why would you like to join the pilot?'), { target: { value: '<b>hello</b>' } })
    submit()
    expect(screen.getByText('Please keep it to 280 characters of plain text (no < or >).')).toBeTruthy()
    expect(f).not.toHaveBeenCalled()
  })

  it('hides the honeypot from people and assistive technology', () => {
    setup()
    const hp = document.getElementById('wl-website') as HTMLInputElement
    expect(hp.tabIndex).toBe(-1)
    expect(hp.closest('[aria-hidden="true"]')).not.toBeNull()
  })

  it('sends exactly the expected fields to the server function, with no key or token', async () => {
    const f = setup()
    fillRequired()
    fireEvent.click(screen.getByLabelText('Primarily creating content'))
    fireEvent.change(screen.getByLabelText('Primary platform'), { target: { value: 'youtube' } })
    fireEvent.change(screen.getByLabelText('Audience size'), { target: { value: '10k_50k' } })
    fireEvent.change(screen.getByLabelText('How often do you publish?'), { target: { value: 'weekly' } })
    fireEvent.change(screen.getByLabelText(/Public profile link/), { target: { value: ' https://YouTube.com/@maya ' } })
    fireEvent.click(screen.getByLabelText('Books & writing'))
    fireEvent.change(screen.getByLabelText('Why would you like to join the pilot?'), { target: { value: '  I make music videos\n\nfor my fans.  ' } })
    fireEvent.change(screen.getByLabelText(/How did you hear about Splitpost\?/), { target: { value: 'creator' } })
    await tokenReady()
    submit()
    await waitFor(() => expect(screen.getByTestId('waitlist-success')).toBeTruthy())
    // The success screen says how to leave the waitlist, by email to the privacy contact.
    const leave = screen.getByTestId('waitlist-leave')
    expect(leave.textContent).toContain('privacy@splitpost.ca')
    expect(leave.querySelector('a')?.getAttribute('href')).toBe('mailto:privacy@splitpost.ca')
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('https://kpudeppgokpjhvaqrprn.supabase.co/functions/v1/join-waitlist')
    expect(init.headers).toEqual({ 'Content-Type': 'application/json' })
    expect(JSON.parse(init.body as string)).toEqual({
      email: 'maya@example.com',
      country: 'CA',
      participation: 'creating',
      contentInterests: ['music', 'books'],
      motivation: 'I make music videos for my fans.',
      feedbackWilling: 'yes',
      platform: 'youtube',
      audienceSize: '10k_50k',
      publishingFrequency: 'weekly',
      creatorProfileUrl: 'https://youtube.com/@maya',
      heardVia: 'creator',
      source: 'newsletter',
      ageConfirmed: true,
      waitlistConsent: true,
      noticeVersion: 'notice-2026-11',
      creatorRef: null,
      turnstileToken: 'turnstile-token',
      website: '',
    })
    expect(screen.getByRole('heading', { level: 1, name: 'One more step.' })).toBeTruthy()
  })

  it('what the form sends passes the server function check unchanged', async () => {
    const { toPayload } = await import('../../../supabase/functions/join-waitlist/handler')
    const f = setup()
    fillRequired()
    fireEvent.click(screen.getByLabelText('Both creating and supporting creators'))
    fireEvent.change(screen.getByLabelText('Primary platform'), { target: { value: 'tiktok' } })
    fireEvent.change(screen.getByLabelText('Audience size'), { target: { value: 'under_1k' } })
    fireEvent.change(screen.getByLabelText('How often do you publish?'), { target: { value: 'daily' } })
    await tokenReady()
    submit()
    await waitFor(() => expect(screen.getByTestId('waitlist-success')).toBeTruthy())
    const body = sentBody(f)
    const payload = toPayload(body, { emailKey: 'e'.repeat(64), clientKey: 'c'.repeat(64) })
    expect([payload.participation, payload.platform, payload.audienceSize, payload.contentInterests]).toEqual(['both', 'tiktok', 'under_1k', ['music']])
  })

  describe('the success screen on /join', () => {
    const renderJoin = (fetchImpl = respond('ok')) => {
      render(
        <MemoryRouter initialEntries={['/join']}>
          <JoinPage env={{ ...ENV, VITE_PRIVACY_NOTICE_VERSION: '1.0' }} mount={mount} fetchImpl={fetchImpl as unknown as typeof fetch} />
        </MemoryRouter>,
      )
      return fetchImpl
    }

    it('replaces the heading, introduction, form and pilot details once the server confirms', async () => {
      renderJoin()
      expect(screen.getByRole('heading', { level: 1, name: 'Be part of the beginning.' })).toBeTruthy()
      fillRequired()
      await tokenReady()
      submit()
      await waitFor(() => expect(screen.getByTestId('waitlist-success')).toBeTruthy())
      expect(screen.getAllByRole('heading', { level: 1 }).map((h) => h.textContent)).toEqual(['One more step.'])
      for (const id of ['join-intro', 'join-pilot-details']) expect(screen.queryByTestId(id)).toBeNull()
      expect(document.querySelector('form, input, select, textarea')).toBeNull()
      // The approved pre-verification message (final website brief, Nov 29): the address is not verified yet,
      // so "You're on the list!" is kept for /waitlist/verify after the server confirms.
      expect([...screen.getByTestId('waitlist-success-body').querySelectorAll('p')].map((p) => p.textContent)).toEqual([
        'Thank you for taking the first step towards a different kind of social media experience.',
        'Check your inbox and verify your email address to complete your waitlist registration.',
        'We look forward to building something meaningful together.',
      ])
      expect(document.body.textContent).not.toContain("You're on the list!")
      expect(screen.getByTestId('waitlist-success-disclosure').textContent).toBe("Joining the waitlist doesn't guarantee an invitation.")
      // One action: Explore Splitpost, to the homepage. The other links are the privacy ones.
      const links = [...document.querySelectorAll('a')].map((a) => [a.textContent, a.getAttribute('href')])
      expect(links).toEqual([
        ['Explore Splitpost', '/'],
        ['privacy@splitpost.ca', 'mailto:privacy@splitpost.ca'],
        ['Read our privacy notice', '/privacy'],
      ])
      expect(screen.getByTestId('waitlist-leave').textContent).toBe(
        'Changed your mind? Email privacy@splitpost.ca from the address you signed up with to request deletion of your details.',
      )
    })

    it('moves keyboard focus to the heading, without making it a tab stop', async () => {
      renderJoin()
      fillRequired()
      await tokenReady()
      submit()
      const h = await screen.findByRole('heading', { level: 1, name: 'One more step.' })
      // Focus moves just after the success screen renders; wait for it rather than racing it.
      await waitFor(() => expect(document.activeElement).toBe(h))
      expect(h.getAttribute('tabindex')).toBe('-1')
    })

    it("hides the header's waitlist button only while the success screen shows, keeping the logo, navigation and footer", async () => {
      window.scrollTo = vi.fn() as unknown as typeof window.scrollTo
      render(
        <MemoryRouter initialEntries={['/join']}>
          <Routes>
            <Route element={<PublicLayout />}>
              <Route index element={<p>Home page</p>} />
              <Route
                path="join"
                element={<JoinPage env={{ ...ENV, VITE_PRIVACY_NOTICE_VERSION: '1.0' }} mount={mount} fetchImpl={respond('ok') as unknown as typeof fetch} />}
              />
            </Route>
          </Routes>
        </MemoryRouter>,
      )
      const footerJoin = () => screen.getByRole('navigation', { name: 'Footer' }).querySelector('a[href="/join"]')
      // The normal /join page keeps the header button.
      expect(screen.getByTestId('header-waitlist-cta')).toBeTruthy()
      fillRequired()
      await tokenReady()
      submit()
      await screen.findByRole('heading', { level: 1, name: 'One more step.' })
      // Already gone when the heading appears: no frame shows both.
      expect(screen.queryByTestId('header-waitlist-cta')).toBeNull()
      expect(screen.getByRole('link', { name: 'Splitpost home' })).toBeTruthy()
      expect(screen.getByRole('navigation', { name: 'Site' })).toBeTruthy()
      expect(footerJoin()).toBeTruthy()
      expect(document.activeElement?.textContent).toBe('One more step.')
      // Leaving the success screen brings it back.
      fireEvent.click(screen.getByRole('link', { name: 'Explore Splitpost' }))
      await screen.findByText('Home page')
      expect(screen.getByTestId('header-waitlist-cta')).toBeTruthy()
    })

    it('keeps the header button while a failed attempt leaves the form on screen', async () => {
      window.scrollTo = vi.fn() as unknown as typeof window.scrollTo
      render(
        <MemoryRouter initialEntries={['/join']}>
          <Routes>
            <Route element={<PublicLayout />}>
              <Route
                path="join"
                element={
                  <JoinPage
                    env={{ ...ENV, VITE_PRIVACY_NOTICE_VERSION: '1.0' }}
                    mount={mount}
                    fetchImpl={respond('verification_failed', 400) as unknown as typeof fetch}
                  />
                }
              />
            </Route>
          </Routes>
        </MemoryRouter>,
      )
      fillRequired()
      await tokenReady()
      submit()
      await waitFor(() => expect(document.querySelector('[aria-live="polite"]')?.textContent).not.toBe(''))
      expect(screen.getByTestId('header-waitlist-cta')).toBeTruthy()
    })

    it('shows the same screen for a repeat signup, which the server also answers ok', async () => {
      renderJoin(respond('ok'))
      fillRequired()
      await tokenReady()
      submit()
      await waitFor(() => expect(screen.getByTestId('waitlist-success')).toBeTruthy())
    })

    it('never shows it without a confirmed ok: errors stay on the form, in its live region', async () => {
      for (const status of ['verification_failed', 'rate_limited', 'closed', 'invalid', 'notice_changed']) {
        renderJoin(respond(status, 400))
        fillRequired()
        await tokenReady()
        submit()
        await waitFor(() => expect(document.querySelector('[aria-live="polite"]')?.textContent).not.toBe(''))
        expect(screen.queryByTestId('waitlist-success')).toBeNull()
        expect(screen.getByRole('heading', { level: 1, name: 'Be part of the beginning.' })).toBeTruthy()
        cleanup()
      }
      const broken = vi.fn(async () => {
        throw new Error('offline')
      })
      renderJoin(broken as unknown as ReturnType<typeof respond>)
      fillRequired()
      await tokenReady()
      submit()
      await waitFor(() => expect(document.querySelector('[aria-live="polite"]')?.textContent).toContain('Something went wrong'))
      expect(screen.queryByTestId('waitlist-success')).toBeNull()
    })
  })

  it('is one membership for everyone: the participation question is for planning the pilot, never an account type', () => {
    const { container } = render(
      <MemoryRouter>
        <WaitlistForm config={readWaitlistConfig(ENV, NOTICE)!} mount={async () => ({ reset() {}, remove() {} })} fetchImpl={vi.fn()} search="" />
      </MemoryRouter>,
    )
    const text = container.textContent ?? ''
    expect(text).not.toMatch(/account type|creator account|fan account|sign up as a (creator|fan|supporter)/i)
    expect(text).toContain('Everyone who joins gets the same Splitpost.')
    // The same questions are shown to everyone until they choose; only the creator details depend on the choice.
    expect(screen.getByTestId('waitlist-participation')).toBeTruthy()
    expect(screen.getByTestId('waitlist-feedback')).toBeTruthy()
  })

  it('never asks for a creator name or handle: how someone heard about us is a fixed list, and optional', () => {
    setup()
    expect(screen.queryByLabelText(/name or handle/i)).toBeNull()
    const heard = screen.getByLabelText(/How did you hear about Splitpost\?/) as HTMLSelectElement
    expect(heard.tagName).toBe('SELECT')
    expect([...heard.options].map((o) => o.value)).toEqual(['', 'friend', 'creator', 'social_media', 'search', 'news', 'event', 'other'])
    expect(document.querySelectorAll('form input[type="text"]:not([tabindex="-1"])')).toHaveLength(0)
  })

  it('sends how someone heard about us and the creator code as separate fields', async () => {
    const f = setup(respond('ok'), '?src=ig_bio&ref=0123456789abcdef0123')
    fillRequired()
    fireEvent.change(screen.getByLabelText(/How did you hear about Splitpost\?/), { target: { value: 'friend' } })
    await tokenReady()
    submit()
    await waitFor(() => expect(screen.getByTestId('waitlist-success')).toBeTruthy())
    const body = sentBody(f)
    expect(body).toMatchObject({ source: 'ig_bio', heardVia: 'friend', participation: 'supporting', platform: null, creatorRef: '0123456789abcdef0123' })
    for (const k of ['introducerReported', 'introducedByCreator', 'intent', 'interests', 'sharesContent', 'audienceBand']) expect(Object.keys(body)).not.toContain(k)
  })

  it('drops the creator answers if someone changes to supporting', async () => {
    const f = setup()
    fillRequired()
    fireEvent.click(screen.getByLabelText('Primarily creating content'))
    fireEvent.change(screen.getByLabelText('Primary platform'), { target: { value: 'youtube' } })
    fireEvent.change(screen.getByLabelText(/Public profile link/), { target: { value: 'https://example.com/me' } })
    fireEvent.click(screen.getByLabelText('Primarily discovering and supporting creators'))
    expect(screen.queryByTestId('waitlist-creator')).toBeNull()
    await tokenReady()
    submit()
    await waitFor(() => expect(screen.getByTestId('waitlist-success')).toBeTruthy())
    const body = sentBody(f)
    expect([body.participation, body.platform, body.audienceSize, body.publishingFrequency, body.creatorProfileUrl]).toEqual(['supporting', null, null, null, null])
  })

  it('shows clear messages for closed, rate limited and failed checks, and resets the check', async () => {
    for (const [status, message] of [
      ['closed', "The waitlist isn't open right now. Please try again later."],
      ['rate_limited', 'Too many attempts. Please try again later.'],
      ['verification_failed', 'Please complete the check above and try again.'],
      ['notice_changed', 'Our privacy notice has been updated. Please reload the page and try again.'],
    ] as const) {
      setup(respond(status, 400))
      fillRequired()
      await tokenReady()
      submit()
      await waitFor(() => expect(screen.getByTestId('waitlist-message').textContent).toBe(message))
      expect(widgetReset).toHaveBeenCalled()
      cleanup()
    }
  })

  it('shows a generic message when the network fails', async () => {
    setup(vi.fn(async () => Promise.reject(new Error('offline'))))
    fillRequired()
    await tokenReady()
    submit()
    await waitFor(() => expect(screen.getByTestId('waitlist-message').textContent).toBe('Something went wrong. Please try again.'))
  })
})

describe('waitlist and server function agree', () => {
  it('render Turnstile with the action the server requires', async () => {
    const { TURNSTILE_ACTION } = await import('./turnstile')
    const server = await import('../../../supabase/functions/join-waitlist/handler')
    expect(TURNSTILE_ACTION).toBe(server.TURNSTILE_ACTION)
  })

  it('label every code the server accepts exactly once, and the database accepts the same codes (20270129100000)', async () => {
    const { readFileSync } = await import('node:fs')
    const sql = readFileSync('supabase/migrations/20270129100000_sp005_waitlist_application.sql', 'utf8')
    const list = (fn: string) => {
      const body = sql.slice(sql.indexOf(`create function ${fn}()`))
      return [...body.slice(body.indexOf('array['), body.indexOf(']::text[]')).matchAll(/'([^']+)'/g)].map((m) => m[1])
    }
    expect([...application.COUNTRY_CODES]).toEqual(list('ops.waitlist_country_codes'))
    expect([...application.CONTENT_INTERESTS]).toEqual(list('ops.waitlist_content_interest_codes'))
    const pairs: Array<[readonly string[], Record<string, string>]> = [
      [application.PARTICIPATION, application.PARTICIPATION_LABELS],
      [application.CONTENT_INTERESTS, application.INTEREST_LABELS],
      [application.PLATFORMS, application.PLATFORM_LABELS],
      [application.AUDIENCE_SIZES, application.AUDIENCE_LABELS],
      [application.PUBLISHING_FREQUENCIES, application.FREQUENCY_LABELS],
      [application.FEEDBACK, application.FEEDBACK_LABELS],
      [application.HEARD_VIA, application.HEARD_VIA_LABELS],
    ]
    for (const [codes, labels] of pairs) {
      expect(Object.keys(labels)).toEqual([...codes])
      for (const c of codes) expect(sql, c).toContain(`'${c}'`)
    }
    // The member topics, faith excluded (20261123000000).
    expect(application.INTEREST_LABELS).not.toHaveProperty('faith')
    expect(application.creatorTier('5k_10k')).toBe('emerging')
    expect(application.creatorTier('10k_50k')).toBe('established')
    expect(application.creatorTier(null)).toBeNull()
    expect(application.creatorTier('1k_10k')).toBeNull()
  })
})

describe('waitlist button wording follows whether registration is open', () => {
  it('says "Waitlist Opens Soon" while closed and "Join the Waitlist" once the form is configured', async () => {
    const { waitlistCta, WAITLIST_OPEN, WAITLIST_CLOSED_COPY } = await import('./status')
    expect(waitlistCta(false)).toBe('Waitlist Opens Soon')
    expect(waitlistCta(true)).toBe('Join the Waitlist')
    // This repository has no approved notice, so every build is closed today.
    expect(WAITLIST_OPEN).toBe(false)
    expect(waitlistCta()).toBe('Waitlist Opens Soon')
    // The closed wording never claims anyone can sign up.
    for (const t of Object.values(WAITLIST_CLOSED_COPY)) expect(t).not.toMatch(/sign up now|join now|register now/i)
  })
  it('switches to "Join Splitpost" only when registration is authorized, and stays pre-launch by default', async () => {
    const { waitlistCta, readRegistrationOpen, REGISTRATION_OPEN, JOIN_PATH } = await import('./status')
    // One switch: VITE_REGISTRATION_OPEN, exactly 'true'. Off in every build today.
    expect(REGISTRATION_OPEN).toBe(false)
    expect([
      readRegistrationOpen('true'),
      readRegistrationOpen(' true '),
      readRegistrationOpen('1'),
      readRegistrationOpen(undefined),
      readRegistrationOpen(true),
    ]).toEqual([true, true, false, false, false])
    expect(waitlistCta(true, false)).toBe('Join the Waitlist')
    expect(waitlistCta(true, true)).toBe('Join Splitpost')
    // Never a promise the page can't keep: closed means closed, whatever the phase.
    expect(waitlistCta(false, true)).toBe('Waitlist Opens Soon')
    // Every call to action goes to the same one place.
    expect(JOIN_PATH).toBe('/join')
  })
  it('is open exactly when the form would show: same settings, same approved notice', () => {
    expect(readWaitlistConfig(ENV, NOTICE)).not.toBeNull()
    expect(readWaitlistConfig(ENV, null)).toBeNull()
  })
})
