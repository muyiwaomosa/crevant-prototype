// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('./app/designV2', async (load) => ({ ...(await load<object>()), useDesignV3On: () => true }))
import { installGuide } from './app/v8/installGuide'
import { InstallCard, InstallSetting } from './app/v8/installSetting'
import { INSTALL_KEY, shouldOfferInstall, installPlace, listenForInstall, putOffInstall } from './install'

const SAFARI = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.1 Mobile/15E148 Safari/604.1'
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Safari/605.1.15'
const ANDROID = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36'
const WINDOWS = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36'
const using = (ua: string) => vi.spyOn(window.navigator, 'userAgent', 'get').mockReturnValue(ua)
const DAY = 24 * 60 * 60_000
const offered = () => {
  const prompt = vi.fn(async () => undefined)
  const offer = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), { prompt, userChoice: Promise.resolve({ outcome: 'accepted' }) })
  act(() => void window.dispatchEvent(offer))
  return { prompt, offer }
}

beforeEach(() => window.localStorage.clear())
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('which browser this is', () => {
  it.each([
    [SAFARI, 'ios'],
    [SAFARI.replace('27.1', '26.2'), 'ios-26'],
    [SAFARI.replace('27.1', '18.5'), 'ios-old'],
    [SAFARI.replace('Version/27.1', 'CriOS/143.0'), 'ios-chrome'],
    [SAFARI.replace('Version/27.1', 'FxiOS/145.0'), 'ios-browser'],
    [SAFARI + ' Instagram 400.0', 'in-app-ios'],
    [ANDROID, 'chrome'],
    [ANDROID.replace('Chrome/', 'SamsungBrowser/29.0 Chrome/'), 'samsung'],
    [ANDROID + ' EdgA/143.0', 'edge'],
    [ANDROID + ' OPR/90.0', 'android'],
    ['Mozilla/5.0 (Android 15; Mobile; rv:145.0) Gecko/145.0 Firefox/145.0', 'firefox'],
    [ANDROID.replace('; K)', '; K; wv)'), 'in-app-android'],
    [WINDOWS, 'desktop-chrome'],
    [WINDOWS + ' Edg/143.0', 'desktop-edge'],
    ['Mozilla/5.0 (Windows NT 10.0; rv:145.0) Gecko/20100101 Firefox/145.0', 'desktop'],
    [MAC, 'mac-safari'],
  ])('%s is %s', (ua, place) => expect(installPlace(ua)).toBe(place))
  it('an iPad, which says it is a Mac', () => expect(installPlace(MAC, 5)).toBe('ipad'))
})

describe('the guide uses each browser’s own words', () => {
  const words = (ua: string) => {
    using(ua)
    render(<InstallSetting />)
    fireEvent.click(screen.getByTestId('install-open'))
    return screen.getByTestId('install-sheet').textContent
  }
  it('Chrome on Android: Install and create shortcut, then Install and not Create shortcut', () => {
    const t = words(ANDROID)
    expect(t).toContain('Tap Install and create shortcut')
    expect(t).toContain('It may say Add to Home screen or Install app.')
    expect(t).toContain('Choose Install, not Create shortcut')
    expect(screen.getByTestId('install-arrow')).toBeTruthy()
  })
  it('Safari on iPhone: its own menu, then Share, View More, Add to Home Screen, Open as Web App', () => {
    const t = words(SAFARI)
    for (const w of ['Tap the lines to the left of the web address, then Share', 'Tap View More, then Add to Home Screen', 'Open as Web App']) expect(t).toContain(w)
    expect(t).not.toContain('Install')
  })
  it('Safari 26 keeps Share behind the three dots on the right, and the arrow points at that side', () => {
    const arrow = () => screen.getByText('Start down here').parentElement!.dataset.at
    expect(words(SAFARI.replace('27.1', '26.2'))).toContain('Tap the three dots to the right of the web address, then Share')
    expect(arrow()).toBe('down-right')
    cleanup()
    words(SAFARI)
    expect(arrow()).toBe('down-left')
  })
  it('Edge and Samsung Internet have their own', () => {
    expect(words(ANDROID + ' EdgA/143.0')).toContain('Tap Add to phone')
    cleanup()
    expect(words(ANDROID.replace('Chrome/', 'SamsungBrowser/29.0 Chrome/'))).toContain('Tap Add page to, then Home screen')
  })
  it('inside another app: the link to copy, and the address in words when copying isn’t allowed', async () => {
    expect(words(SAFARI + ' Instagram 400.0')).toContain('Open Safari and paste the link')
    const writeText = vi.fn(async (_: string) => undefined)
    vi.stubGlobal('navigator', Object.assign(Object.create(window.navigator), { clipboard: { writeText } }))
    fireEvent.click(screen.getByTestId('install-copy'))
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('Now open Safari and paste it.'))
    expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/app`)
    writeText.mockRejectedValueOnce(new Error('no'))
    fireEvent.click(screen.getByTestId('install-copy'))
    await waitFor(() => expect(screen.getByRole('status').textContent).toMatch(/In Safari, go to .+\/app$/))
  })
  it('every place has steps', () => {
    for (const p of ['ios', 'ios-26', 'ios-old', 'ipad', 'ios-chrome', 'ios-browser', 'chrome', 'samsung', 'edge', 'firefox', 'android', 'mac-safari', 'desktop-chrome', 'desktop-edge', 'desktop'] as const) expect(installGuide(p).steps.length, p).toBeGreaterThan(0)
  })
})

describe('when Home offers it', () => {
  it('from the first visit; Not now for 30 days, and twice is the last', () => {
    expect(shouldOfferInstall(DAY)).toBe(true)
    expect(shouldOfferInstall(2 * DAY)).toBe(true) // still there until it is answered
    putOffInstall(3 * DAY)
    expect(shouldOfferInstall(20 * DAY)).toBe(false)
    expect(shouldOfferInstall(34 * DAY)).toBe(true)
    putOffInstall(34 * DAY)
    expect(shouldOfferInstall(400 * DAY)).toBe(false)
  })
  it('a "Not now" from before, when visits were counted, still holds', () => {
    window.localStorage.setItem(INSTALL_KEY, JSON.stringify({ visits: 3, seen: DAY, put: 1, until: 30 * DAY }))
    expect(shouldOfferInstall(10 * DAY)).toBe(false)
    expect(shouldOfferInstall(31 * DAY)).toBe(true)
  })
  it('a broken note on the device never breaks Home', () => {
    window.localStorage.setItem(INSTALL_KEY, 'x{')
    expect(shouldOfferInstall()).toBe(false)
  })

  it('the card opens the guide; closing the guide puts the card away', async () => {
    using(SAFARI)
    window.localStorage.clear()
    render(<InstallCard />)
    const card = await screen.findByTestId('install-card')
    fireEvent.click(within(card).getByTestId('install-card-add'))
    fireEvent.click(within(screen.getByTestId('install-sheet')).getByRole('button', { name: 'Close' }))
    expect(screen.queryByTestId('install-card')).toBeNull()
    expect(shouldOfferInstall()).toBe(false)
  })
  it('Not now; and never on a computer or once opened from the home screen', async () => {
    using(ANDROID)
    window.localStorage.clear()
    const { unmount } = render(<InstallCard />)
    fireEvent.click(await screen.findByTestId('install-card-later'))
    expect(screen.queryByTestId('install-card')).toBeNull()
    unmount()
    window.localStorage.clear()
    using(WINDOWS)
    const again = render(<InstallCard />)
    expect(screen.queryByTestId('install-card')).toBeNull()
    again.unmount()
    using(ANDROID)
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q === '(display-mode: standalone)', addEventListener() {}, removeEventListener() {} }))
    render(<><InstallCard /><InstallSetting /></>)
    expect(screen.queryByTestId('install-card')).toBeNull()
    expect(screen.queryByTestId('settings-install')).toBeNull()
  })
  it('where the browser offers to install, one tap asks; never by itself; and it is done for good after', async () => {
    using(ANDROID)
    window.localStorage.clear()
    listenForInstall()
    render(<><InstallCard /><InstallSetting /></>)
    await screen.findByTestId('install-card')
    const { prompt, offer } = offered()
    // The browser's own banner is held back.
    expect(offer.defaultPrevented).toBe(true)
    expect(prompt).not.toHaveBeenCalled()
    fireEvent.click(screen.getByTestId('install-card-add'))
    await waitFor(() => expect(screen.queryByTestId('install-card')).toBeNull())
    expect(prompt).toHaveBeenCalledTimes(1)
    expect(screen.queryByTestId('install-sheet')).toBeNull()
    act(() => void window.dispatchEvent(new Event('appinstalled')))
    expect(screen.getByRole('status').textContent).toContain('Splitpost is on your phone')
    expect(shouldOfferInstall(Date.now() + 999 * DAY)).toBe(false)
  })
})
