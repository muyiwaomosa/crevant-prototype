// @vitest-environment jsdom
// SP-ACT-001 R2.8 (contextual education) and R2.9 (referral visibility) in the app. The database read behind R2.9 is
// proven in supabase/tests-local/740_referral_visibility.sql.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import type { ReactNode } from 'react'
import { AppApiError, type AppApi, type ReferralVisibility } from './api'
import { AppApiProvider, ProfileProvider, useAppApi } from './AppApiContext'
import {
  EducationMomentsView,
  EducationProvider,
  FIRST_FOLLOW_COPY,
  FIRST_POINTS_COPY,
  ReferralVisibilityCard,
  WelcomeBackLine,
  localDay,
  noteFollows,
  placesText,
  readEducation,
} from './education'

vi.mock('./tour', () => ({ useTour: () => null }))
vi.mock('./connection', () => ({ useConnection: () => null }))

const ME = { id: 'me-1', createdAt: '2026-12-01T00:00:00Z', username: 'ada', displayName: 'Ada Lovelace' }
const KEY = `splitpost.education.${ME.id}`

function fakeApi(over: Partial<AppApi> = {}): AppApi {
  return { follow: vi.fn(async () => undefined), ...over } as unknown as AppApi
}

function FollowButton() {
  const api = useAppApi()
  return (
    <button type="button" onClick={() => void api.follow('creator-1', 'profile').catch(() => undefined)}>
      Follow
    </button>
  )
}

function Area({ api, children }: { api: AppApi; children: ReactNode }) {
  return (
    <MemoryRouter>
      <AppApiProvider api={api}>
        <ProfileProvider value={{ profile: ME, refresh: async () => undefined }}>
          <EducationProvider>{children}</EducationProvider>
        </ProfileProvider>
      </AppApiProvider>
    </MemoryRouter>
  )
}

beforeEach(() => window.localStorage.clear())
afterEach(() => cleanup())

describe('R2.8 the first follow', () => {
  it('notes a follow only once it succeeds, and passes every other method through', async () => {
    const onFollow = vi.fn()
    const ok = noteFollows(fakeApi({ unfollow: vi.fn(async () => undefined) }), onFollow)
    await ok.follow('c', 'profile')
    await ok.unfollow('c')
    expect(onFollow).toHaveBeenCalledTimes(1)
    const failing = noteFollows(fakeApi({ follow: vi.fn(async () => Promise.reject(new AppApiError('rate_limited'))) }), onFollow)
    await expect(failing.follow('c', 'profile')).rejects.toBeInstanceOf(AppApiError)
    expect(onFollow).toHaveBeenCalledTimes(1)
  })

  it('shows once after the first follow: what following does, how a Clique differs, the next step; non-modal and dismissible', async () => {
    const api = fakeApi()
    const view = render(
      <Area api={api}>
        <FollowButton />
        <EducationMomentsView earned={false} tourOpen={false} />
      </Area>,
    )
    expect(screen.queryByTestId('education-first-follow')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Follow' }))
    const panel = await screen.findByTestId('education-first-follow')
    expect(api.follow).toHaveBeenCalledWith('creator-1', 'profile')
    expect(panel.textContent).toContain(FIRST_FOLLOW_COPY.follow)
    expect(panel.textContent).toContain(FIRST_FOLLOW_COPY.clique)
    expect(screen.getByRole('link', { name: FIRST_FOLLOW_COPY.next }).getAttribute('href')).toBe('/app/clique')
    // A labelled region, never a modal dialog; focus stays on the button the member used.
    expect(screen.getByRole('region', { name: FIRST_FOLLOW_COPY.title })).toBe(panel)
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.getByTestId('education-announce').textContent).toContain(FIRST_FOLLOW_COPY.title)
    // Recorded as it appears, per account.
    expect(readEducation(ME.id).seen.first_follow).toBeTruthy()
    // Escape closes it from anywhere.
    fireEvent.keyDown(document.body, { key: 'Escape' })
    expect(screen.queryByTestId('education-first-follow')).toBeNull()
    // Another follow, or another visit: never again.
    fireEvent.click(screen.getByRole('button', { name: 'Follow' }))
    await waitFor(() => expect(api.follow).toHaveBeenCalledTimes(2))
    expect(screen.queryByTestId('education-first-follow')).toBeNull()
    view.unmount()
    render(
      <Area api={api}>
        <FollowButton />
        <EducationMomentsView earned={false} tourOpen={false} />
      </Area>,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Follow' }))
    await waitFor(() => expect(api.follow).toHaveBeenCalledTimes(3))
    expect(screen.queryByTestId('education-first-follow')).toBeNull()
  })

  it('a failed follow shows nothing, and nothing shows while the tour is open', async () => {
    const failing = fakeApi({ follow: vi.fn(async () => Promise.reject(new AppApiError('rate_limited'))) })
    render(
      <Area api={failing}>
        <FollowButton />
        <EducationMomentsView earned={false} tourOpen={false} />
      </Area>,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Follow' }))
    await waitFor(() => expect(failing.follow).toHaveBeenCalled())
    expect(screen.queryByTestId('education-first-follow')).toBeNull()
    expect(readEducation(ME.id).seen.first_follow).toBeUndefined()
    cleanup()
    render(
      <Area api={fakeApi()}>
        <FollowButton />
        <EducationMomentsView earned={false} tourOpen />
      </Area>,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Follow' }))
    await act(async () => undefined)
    expect(screen.queryByTestId('education-first-follow')).toBeNull()
    expect(readEducation(ME.id).seen.first_follow).toBeUndefined()
  })
})

describe('R2.8 the first points', () => {
  it('shows the D12 wording once, the first time points are earned, closed with Got it', () => {
    const view = render(
      <Area api={fakeApi()}>
        <EducationMomentsView earned={false} tourOpen={false} />
      </Area>,
    )
    expect(screen.queryByTestId('education-first-points')).toBeNull()
    view.rerender(
      <Area api={fakeApi()}>
        <EducationMomentsView earned tourOpen={false} />
      </Area>,
    )
    const panel = screen.getByTestId('education-first-points')
    expect(panel.textContent).toContain('Early access points and earnings are simulated, have no monetary value and cannot be redeemed.')
    expect(panel.textContent).toContain(FIRST_POINTS_COPY.future)
    // No promise of conversion or of money.
    expect(panel.textContent).not.toMatch(/will (be )?(convert|redeem|pay)|cash out|worth \$/i)
    expect(screen.queryByRole('dialog')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Got it' }))
    expect(screen.queryByTestId('education-first-points')).toBeNull()
    expect(readEducation(ME.id).seen.first_points).toBeTruthy()
    view.unmount()
    render(
      <Area api={fakeApi()}>
        <EducationMomentsView earned tourOpen={false} />
      </Area>,
    )
    expect(screen.queryByTestId('education-first-points')).toBeNull()
  })

  it('the first follow comes first; the points moment follows once it is closed', async () => {
    render(
      <Area api={fakeApi()}>
        <FollowButton />
        <EducationMomentsView earned tourOpen={false} />
      </Area>,
    )
    // Points were earned before any follow: the points moment shows.
    expect(screen.getByTestId('education-first-points')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: `Close: ${FIRST_POINTS_COPY.title}` }))
    fireEvent.click(screen.getByRole('button', { name: 'Follow' }))
    expect(await screen.findByTestId('education-first-follow')).toBeTruthy()
    expect(screen.queryByTestId('education-first-points')).toBeNull()
  })
})

describe('R2.8 welcome back on Home', () => {
  it('not on the first day; once on a later day, with the first name; dismissible; never again', () => {
    const view = render(
      <Area api={fakeApi()}>
        <WelcomeBackLine />
      </Area>,
    )
    expect(screen.queryByTestId('welcome-back')).toBeNull()
    expect(readEducation(ME.id).firstDay).toBe(localDay())
    view.unmount()
    // The member's first day here was yesterday.
    window.localStorage.setItem(KEY, JSON.stringify({ ...readEducation(ME.id), firstDay: '2000-01-01' }))
    const again = render(
      <Area api={fakeApi()}>
        <WelcomeBackLine />
      </Area>,
    )
    const line = screen.getByTestId('welcome-back')
    expect(line.textContent).toContain('Welcome back, Ada.')
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss the welcome back message' }))
    expect(screen.queryByTestId('welcome-back')).toBeNull()
    again.unmount()
    render(
      <Area api={fakeApi()}>
        <WelcomeBackLine />
      </Area>,
    )
    expect(screen.queryByTestId('welcome-back')).toBeNull()
  })

  it('outside the members area it renders nothing', () => {
    render(<WelcomeBackLine />)
    expect(screen.queryByTestId('welcome-back')).toBeNull()
  })
})

describe('R2.9 referral visibility', () => {
  const open: ReferralVisibility = { hasLink: true, state: 'open', placesLeftToday: 3, perLinkDaily: 25, sharedLimit: false, joined: ['Ada', 'Ben'], joinedCount: 2 }
  function show(read: AppApi['myReferralVisibility']) {
    return render(
      <MemoryRouter>
        <AppApiProvider api={fakeApi({ myReferralVisibility: read })}>
          <ReferralVisibilityCard />
        </AppApiProvider>
      </MemoryRouter>,
    )
  }

  it('lists the display names of members who joined through my link, and places left today', async () => {
    show(async () => open)
    const list = await screen.findByRole('list', { name: 'Members who joined through your link' })
    expect([...list.querySelectorAll('li')].map((li) => li.textContent)).toEqual(['Ada', 'Ben'])
    expect(screen.getByTestId('referral-places').textContent).toBe('3 places left on your link today (up to 25 a day).')
  })

  it('says when nobody has joined yet, and each limit state', async () => {
    show(async () => ({ ...open, joined: [], joinedCount: 0, state: 'referrer_limit', placesLeftToday: 0 }))
    expect(await screen.findByTestId('referral-joined-none')).toBeTruthy()
    expect(screen.getByTestId('referral-places').textContent).toBe("Your link has reached today's limit of 25. It opens again tomorrow.")
    expect(placesText({ ...open, placesLeftToday: 1, sharedLimit: true })).toBe(
      '1 place left on your link today (up to 25 a day). Places across Splitpost are limited today, so fewer may be available.',
    )
    expect(placesText({ ...open, state: 'full', placesLeftToday: 0 })).toMatch(/full for today/)
    expect(placesText({ ...open, state: 'paused', placesLeftToday: 0 })).toMatch(/paused/)
    expect(placesText({ ...open, state: 'closed', placesLeftToday: 0 })).toMatch(/not open to new members yet/)
    expect(placesText({ ...open, state: 'no_link', hasLink: false, placesLeftToday: null })).toMatch(/personal link/)
  })

  it('shows a count beyond the names listed', async () => {
    show(async () => ({ ...open, joined: ['Ada'], joinedCount: 101 }))
    expect((await screen.findByTestId('referral-joined')).textContent).toContain('and 100 more')
  })

  it('referral visibility renders nothing when the function is missing', async () => {
    const read = vi.fn(async () => null)
    show(read)
    await waitFor(() => expect(read).toHaveBeenCalled())
    expect(screen.queryByTestId('referral-visibility')).toBeNull()
    cleanup()
    show(async () => Promise.reject(new AppApiError('unknown')))
    await act(async () => undefined)
    expect(screen.queryByTestId('referral-visibility')).toBeNull()
    cleanup()
    // An API without the method (older test doubles, or a build without it).
    show(undefined)
    await act(async () => undefined)
    expect(screen.queryByTestId('referral-visibility')).toBeNull()
  })
})
