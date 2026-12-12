// @vitest-environment jsdom
// SP-PRODUCT-003 v3.1 Package A: membership interest (membership_interest), repost muting (repost_mutes), How to Earn
// and the founder's membership interest panel. Each switch is off on Staging until the founder turns it on.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import type { ReactNode } from 'react'
import type { AppApi, EarningRules, Features, MembershipInterestReport, SupportChoice } from './api'
import { AppApiProvider } from './AppApiContext'
import { RepostMuteButton, SupportButton } from './relationships'
import { MembershipInterestPanel } from './control'
import { HowToEarn } from './earningRules'

afterEach(() => cleanup())

const features = (over: Partial<Features>) =>
  vi.fn(async () => ({ ads: true, sharing: true, videoPosts: false, videoPlayback: true, photos: false, rewards: true, ...over }) as Features)

function show(over: Partial<AppApi>, node: ReactNode) {
  const api = new Proxy(over, {
    get: (t, k: string) => (k in t ? t[k as keyof AppApi] : () => Promise.reject(new Error(`unexpected call: ${k}`))),
  }) as AppApi
  return render(
    <MemoryRouter>
      <AppApiProvider api={api}>{node}</AppApiProvider>
    </MemoryRouter>,
  )
}

const creator = { id: 'c1', displayName: 'Nadia Okafor' }

function supportServer(on: boolean, initial: SupportChoice | null = null) {
  const state = { choice: initial as SupportChoice | null }
  const recordSupportIntent = vi.fn(async (_id: string, c: SupportChoice | 'withdrawn') => {
    state.choice = c === 'withdrawn' ? null : c
  })
  const recordSupportInterestStep = vi.fn(async () => undefined)
  const api: Partial<AppApi> = {
    features: features({ membershipInterest: on }),
    supportIntent: vi.fn(async () => state.choice),
    recordSupportIntent,
    recordSupportInterestStep,
  }
  return { api, state, recordSupportIntent, recordSupportInterestStep }
}

describe('Package A: membership interest', () => {
  it('with the switch off, Support keeps today’s sheet and counts nothing', async () => {
    const s = supportServer(false)
    show(s.api, <SupportButton creator={creator} />)
    fireEvent.click(await screen.findByTestId('support-button'))
    expect(await screen.findByTestId('support-sheet')).toBeTruthy()
    expect(screen.queryByTestId('membership-interest-sheet')).toBeNull()
    expect(s.recordSupportInterestStep).not.toHaveBeenCalled()
  })

  it('with the switch on: $5, $10, $15, $25, another amount or not sure, then a confirmation step', async () => {
    const s = supportServer(true)
    show(s.api, <SupportButton creator={creator} />)
    fireEvent.click(await screen.findByTestId('support-button'))
    const sheet = await screen.findByTestId('membership-interest-sheet')
    for (const v of ['usd_5', 'usd_10', 'usd_15', 'usd_25', 'custom', 'not_sure']) expect(within(sheet).getByTestId(`membership-option-${v}`)).toBeTruthy()
    expect(within(sheet).getByTestId('membership-disclosure').textContent).toMatch(/nothing is charged/i)
    await waitFor(() => expect(s.recordSupportInterestStep).toHaveBeenCalledWith('c1', 'opened'))
    fireEvent.click(within(sheet).getByTestId('membership-option-usd_15').querySelector('input') ?? within(sheet).getByTestId('membership-option-usd_15'))
    expect(s.recordSupportInterestStep).toHaveBeenCalledWith('c1', 'amount_selected')
    // Nothing is recorded before the member confirms.
    fireEvent.click(within(sheet).getByTestId('membership-continue'))
    expect(s.recordSupportIntent).not.toHaveBeenCalled()
    expect(within(sheet).getByTestId('membership-confirm').textContent).toContain('$15 a month')
    fireEvent.click(within(sheet).getByTestId('membership-confirm-button'))
    await waitFor(() => expect(s.recordSupportIntent).toHaveBeenCalledWith('c1', 'usd_15'))
    await waitFor(() => expect(s.recordSupportInterestStep).toHaveBeenCalledWith('c1', 'confirmed'))
    expect(await within(sheet).findByText(/Recorded: interested in \$15 a month/)).toBeTruthy()
  })

  it('another amount takes whole dollars from 1 to 500 only', async () => {
    const s = supportServer(true)
    show(s.api, <SupportButton creator={creator} />)
    fireEvent.click(await screen.findByTestId('support-button'))
    const sheet = await screen.findByTestId('membership-interest-sheet')
    fireEvent.click(within(sheet).getByTestId('membership-option-custom').querySelector('input') ?? within(sheet).getByTestId('membership-option-custom'))
    const input = within(sheet).getByTestId('membership-custom-amount') as HTMLInputElement
    const cont = within(sheet).getByTestId('membership-continue') as HTMLButtonElement
    for (const bad of ['0', '501', '012', 'abc', '']) {
      fireEvent.change(input, { target: { value: bad } })
      expect(cont.disabled).toBe(true)
    }
    // Only digits are kept, at most three.
    fireEvent.change(input, { target: { value: '7.5' } })
    expect(input.value).toBe('75')
    fireEvent.change(input, { target: { value: '12345' } })
    expect(input.value).toBe('123')
    fireEvent.change(input, { target: { value: '40' } })
    expect(cont.disabled).toBe(false)
    fireEvent.click(cont)
    fireEvent.click(within(sheet).getByTestId('membership-confirm-button'))
    await waitFor(() => expect(s.recordSupportIntent).toHaveBeenCalledWith('c1', 'usd_40'))
  })

  it('closing without confirming is counted as cancelled', async () => {
    const s = supportServer(true)
    show(s.api, <SupportButton creator={creator} />)
    fireEvent.click(await screen.findByTestId('support-button'))
    const sheet = await screen.findByTestId('membership-interest-sheet')
    fireEvent.click(within(sheet).getByRole('button', { name: /not now/i }))
    expect(s.recordSupportInterestStep).toHaveBeenCalledWith('c1', 'cancelled')
    expect(s.recordSupportIntent).not.toHaveBeenCalled()
  })
})

describe('Package A: repost muting', () => {
  function muteServer(on: boolean, muted: boolean | null) {
    const state = { muted }
    const api: Partial<AppApi> = {
      features: features({ repostMutes: on }),
      repostsMuted: vi.fn(async () => state.muted),
      muteReposts: vi.fn(async () => void (state.muted = true)),
      unmuteReposts: vi.fn(async () => void (state.muted = false)),
    }
    return { api, state }
  }
  const member = { id: 'm1', displayName: 'Jo Bloggs' }

  it('mutes and unmutes, saying what changes and what does not', async () => {
    const s = muteServer(true, false)
    show(s.api, <RepostMuteButton member={member} />)
    const button = await screen.findByTestId('repost-mute-button')
    expect(button.textContent).toContain('Mute reposts')
    fireEvent.click(button)
    await waitFor(() => expect(screen.getByTestId('repost-mute-note').textContent).toBe("You won't see Jo's reposts on Home. Their own posts still show."))
    expect(s.api.muteReposts).toHaveBeenCalledWith('m1')
    expect(screen.getByTestId('repost-mute-button').textContent).toContain('Unmute reposts')
    fireEvent.click(screen.getByTestId('repost-mute-button'))
    await waitFor(() => expect(s.api.unmuteReposts).toHaveBeenCalledWith('m1'))
    expect(screen.getByTestId('repost-mute-note').textContent).toBe("Jo's reposts can show on your Home again.")
  })

  it('shows nothing with the switch off, but always lets a member who muted unmute', async () => {
    const off = muteServer(false, false)
    show(off.api, <RepostMuteButton member={member} />)
    await waitFor(() => expect(off.api.repostsMuted).toHaveBeenCalled())
    await new Promise((r) => setTimeout(r, 10))
    expect(screen.queryByTestId('repost-mute-button')).toBeNull()
    cleanup()
    const muted = muteServer(false, true)
    show(muted.api, <RepostMuteButton member={member} />)
    expect((await screen.findByTestId('repost-mute-button')).textContent).toContain('Unmute reposts')
  })

  it('shows nothing on a database without it', async () => {
    const s = muteServer(true, null)
    show(s.api, <RepostMuteButton member={member} />)
    await waitFor(() => expect(s.api.repostsMuted).toHaveBeenCalled())
    await new Promise((r) => setTimeout(r, 10))
    expect(screen.queryByTestId('repost-mute-button')).toBeNull()
  })
})

const rules = (over: Partial<EarningRules> = {}): EarningRules => ({
  rewardsPaused: false,
  cliqueLoyalty: true,
  loyalty: {
    version: 'loyalty-v0',
    basePoints: 4,
    periodicBonusIntro: null,
    periodicBonusBoosted: null,
    memberBonusBudget: null,
    bonusPeriodDays: 7,
    consistencyPeriodDays: 7,
    consistencyShare: 0.5,
    consistencyMinLatestPosts: 3,
    newContentWindowHours: 168,
    requirePostAfterCliqueJoin: true,
    maxEarningCreators: 25,
    replacementCooldownHours: 336,
    reviewHoldDays: 7,
  },
  reading: {
    version: 'reading-v3',
    textWordsPerSecond: 5,
    textFloorMs: 4000,
    textCapMs: 60000,
    photoMs: 5000,
    photoCaptionTime: true,
    videoRequiredShare: 0.5,
    videoMinMs: 5000,
    videoCapMs: 30000,
    visibleShare: 0.6,
    videoMaxRate: null,
  },
  referralPoints: 10,
  contentAdSplit: { creatorPct: 40, poolPct: 20, splitpostPct: 40 },
  ...over,
})

describe('Package A: How to Earn', () => {
  it('lists the rules in force with their values, what does not earn, and the versions', () => {
    show({}, <HowToEarn rules={rules()} />)
    const list = screen.getAllByTestId('split-earn-rule').map((li) => li.getAttribute('data-rule'))
    expect(list).toEqual(['clique_posts', 'slots', 'qualified_view', 'referrals', 'reviews', 'creators'])
    expect(screen.getAllByTestId('split-earn-value').map((v) => v.textContent)).toEqual(['4points', '10points'])
    expect(screen.getByTestId('split-earn-not').textContent).toMatch(/reposting/)
    expect(screen.getByTestId('split-earn-versions').textContent).toBe('Rules in force: loyalty-v0, reading-v3. Connection Points have no cash value.')
    expect(screen.queryByTestId('split-earn-paused')).toBeNull()
    expect(screen.getByTestId('split-earn').textContent).not.toMatch(/\$|redeem|per 1,000/i)
  })

  it('says when earning is paused, and that the rules cannot be shown when they cannot be read', () => {
    show({}, <HowToEarn rules={rules({ rewardsPaused: true })} />)
    expect(screen.getByTestId('split-earn-paused')).toBeTruthy()
    cleanup()
    show({}, <HowToEarn rules={null} />)
    expect(screen.getByTestId('split-earn-unavailable')).toBeTruthy()
  })
})

describe('Package A: the founder’s membership interest panel', () => {
  const report: MembershipInterestReport = {
    label: 'Membership interest only: non-binding, never a payment, pledge or revenue.',
    switchOn: false,
    confirmedInterest: 7,
    notSure: 1,
    uniqueMembers: 4,
    uniqueCreators: 3,
    hypotheticalMonthlyDollars: 595,
    byAmount: [
      { amount: 5, count: 2 },
      { amount: 40, count: 1 },
    ],
    customAmounts: 2,
    funnel28d: { opened: { events: 9, members: 4 }, confirmed: { events: 7, members: 4 } },
  }

  it('shows the counts, labelled as interest and never revenue', async () => {
    show({ founderMembershipInterest: vi.fn(async () => report) }, <MembershipInterestPanel />)
    const label = await screen.findByTestId('membership-interest-label')
    expect(label.textContent).toContain('non-binding')
    expect(label.textContent).toContain('Switch off.')
    expect(screen.getByTestId('membership-interest-confirmed').textContent).toBe('7')
    expect(screen.getByTestId('membership-interest-members').textContent).toBe('4')
    expect(screen.getByTestId('membership-interest-creators').textContent).toBe('3')
    expect(screen.getByTestId('membership-interest-not-sure').textContent).toBe('1')
    expect(screen.getByTestId('membership-interest-hypothetical').textContent).toContain('$595')
    expect(screen.getByTestId('membership-interest-hypothetical').textContent).toContain('interest, not revenue')
    expect(within(screen.getByTestId('membership-interest-by-amount')).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['$5 a month2', '$40 a month1'])
    expect(screen.getByTestId('membership-interest-funnel').textContent).toContain('Opened the dialog9 (4 members)')
  })

  it('renders nothing on a database without it', async () => {
    const f = vi.fn(async () => null)
    const { container } = show({ founderMembershipInterest: f }, <MembershipInterestPanel />)
    await waitFor(() => expect(f).toHaveBeenCalled())
    await waitFor(() => expect(container.textContent).toBe(''))
  })
})
