// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { InstallSetting } from './app/v8/installSetting'
import { installPlace, listenForInstall } from './install'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})
const SAFARI = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1'
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Safari/605.1.15'

describe('Add to home screen', () => {
  it('knows which steps a browser needs', () => {
    expect(installPlace(SAFARI)).toBe('ios')
    expect(installPlace(SAFARI.replace('Version/18.5', 'CriOS/139.0'))).toBe('ios-browser')
    expect(installPlace(SAFARI + ' Instagram 380.0')).toBe('in-app')
    expect(installPlace(MAC, 5)).toBe('ios') // an iPad
    expect(installPlace(MAC, 0)).toBe('mac-safari')
    expect(installPlace('Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 Chrome/139.0 Mobile Safari/537.36')).toBe('android')
    expect(installPlace('Mozilla/5.0 (Linux; Android 15; Pixel 9; wv) AppleWebKit/537.36 Chrome/139.0 Mobile Safari/537.36')).toBe('in-app')
    expect(installPlace('Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 Chrome/139.0 Safari/537.36')).toBe('desktop')
  })

  it('without an offer from the browser it shows the steps; with one it asks at once, and says when it is done', async () => {
    listenForInstall()
    render(<InstallSetting />)
    fireEvent.click(screen.getByTestId('install-open'))
    expect(screen.getByTestId('install-sheet').textContent).toMatch(/Chrome or Edge/)
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    const prompt = vi.fn(async () => undefined)
    const offer = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), { prompt, userChoice: Promise.resolve({ outcome: 'accepted' }) })
    act(() => void window.dispatchEvent(offer))
    // Never asked by itself, and the browser's own banner is held back.
    expect(offer.defaultPrevented).toBe(true)
    expect(prompt).not.toHaveBeenCalled()
    fireEvent.click(screen.getByTestId('install-open'))
    await waitFor(() => expect(prompt).toHaveBeenCalledTimes(1))
    expect(screen.queryByTestId('install-sheet')).toBeNull()
    act(() => void window.dispatchEvent(new Event('appinstalled')))
    expect(screen.getByRole('status').textContent).toContain('Splitpost is on your home screen')
  })

  it('is gone once Splitpost is open from the home screen', () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q === '(display-mode: standalone)', addEventListener() {}, removeEventListener() {} }))
    render(<InstallSetting />)
    expect(screen.queryByTestId('settings-install')).toBeNull()
  })
})
