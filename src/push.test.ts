// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { keepPush, leavePush, onPushOpen, PUSH_ASK_KEY, PUSH_KEY, pushAnswered, pushBlocked, pushSupport, putOffPush, shouldOfferPush, turnOffPush, turnOnPush } from './push'
import { fakeBrowser, KEY, noBrowser } from './push.testkit'

const DAY = 24 * 60 * 60_000
const OTHER = 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4'
const server = () => ({ add: vi.fn(async () => {}), remove: vi.fn(async () => {}) })
const using = (ua: string) => vi.spyOn(window.navigator, 'userAgent', 'get').mockReturnValue(ua)
const mine = () => JSON.parse(window.localStorage.getItem(PUSH_KEY) ?? 'null') as { member: string } | null

beforeEach(() => window.localStorage.clear())
afterEach(() => {
  noBrowser()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('where they can be had', () => {
  it('a browser that can; an iPhone only from the home screen; and none elsewhere', () => {
    expect(pushSupport()).toBe('none')
    const ua = using('Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.1 Mobile/15E148 Safari/604.1')
    expect(pushSupport()).toBe('install')
    fakeBrowser()
    expect(pushSupport()).toBe('ready')
    ua.mockReturnValue('Mozilla/5.0 (X11; Linux x86_64) Chrome/143.0.0.0 Safari/537.36')
    expect(pushSupport()).toBe('ready')
    expect(pushBlocked()).toBe(false)
  })
})

describe('turning them on and off', () => {
  it('asks first of all (iPhones need it inside the tap), then registers this browser with the time zone', async () => {
    const b = fakeBrowser()
    const s = server()
    expect(await turnOnPush(KEY, s, 'me')).toBe('on')
    expect(b.order).toEqual(['ask', 'register /sw.js', 'subscribe true'])
    expect(s.add).toHaveBeenCalledWith({ endpoint: 'https://web.push.apple.com/1', p256dh: KEY, auth: 'A'.repeat(22) }, expect.any(String))
    expect(mine()?.member).toBe('me')
  })
  it('a no is a no: nothing is registered', async () => {
    const b = fakeBrowser('denied')
    const s = server()
    expect(await turnOnPush(KEY, s, 'me')).toBe('blocked')
    expect(b.order).toEqual(['ask'])
    expect(s.add).not.toHaveBeenCalled()
    expect(pushBlocked()).toBe(true)
    fakeBrowser('default')
    expect(await turnOnPush(KEY, s, 'me')).toBe('dismissed')
  })
  it('an address made for another sender key is replaced', async () => {
    const b = fakeBrowser()
    b.subscribe(OTHER)
    await turnOnPush(KEY, server(), 'me')
    expect(b.order).toEqual(['ask', 'register /sw.js', 'unsubscribe', 'subscribe true'])
  })
  it('off: the browser stops even when the database can’t be told', async () => {
    const b = fakeBrowser()
    const s = server()
    await turnOnPush(KEY, s, 'me')
    s.remove.mockRejectedValue(new Error('offline'))
    await expect(turnOffPush(s)).rejects.toThrow('offline')
    expect(b.state.sub).toBeNull()
    expect(mine()).toBeNull()
  })
})

describe('when the members area opens', () => {
  it('keeps this member’s device working, once a day, and never turns one on by itself', async () => {
    const b = fakeBrowser('granted', 'granted')
    const s = server()
    const state = vi.fn(async () => ({ publicKey: OTHER }))
    await keepPush('me', state, s)
    expect(state).not.toHaveBeenCalled()
    await turnOnPush(KEY, s, 'me')
    await keepPush('me', state, s)
    expect(state).not.toHaveBeenCalled()
    // A day later, with a new sender key.
    await keepPush('me', state, s, Date.now() + DAY + 1)
    expect(s.add).toHaveBeenLastCalledWith(expect.objectContaining({ endpoint: 'https://web.push.apple.com/2' }), expect.anything())
    expect(b.N.requestPermission).toHaveBeenCalledTimes(1)
  })
  it('another account’s are silenced', async () => {
    const b = fakeBrowser()
    await turnOnPush(KEY, server(), 'me')
    await keepPush('someone else', async () => ({ publicKey: KEY }), server())
    expect(b.state.sub).toBeNull()
    expect(mine()).toBeNull()
  })
})

describe('signing out', () => {
  it('forgets this browser; everywhere, all of them; and says nothing where they were never on', async () => {
    const b = fakeBrowser()
    const remove = vi.fn(async () => {})
    await leavePush(remove)
    expect(remove).not.toHaveBeenCalled()
    await turnOnPush(KEY, server(), 'me')
    await leavePush(remove)
    expect(remove).toHaveBeenLastCalledWith('https://web.push.apple.com/1')
    expect(b.state.sub).toBeNull()
    await leavePush(remove, true)
    expect(remove).toHaveBeenLastCalledWith(null)
  })
  it('is never held up or stopped: no answer, an error, or a browser without any of it', async () => {
    await leavePush(() => Promise.reject(new Error('no such function')), true)
    fakeBrowser()
    await turnOnPush(KEY, server(), 'me')
    vi.useFakeTimers()
    const done = leavePush(() => new Promise(() => {}))
    await vi.advanceTimersByTimeAsync(2000)
    await done
  })
})

describe('a tapped notification', () => {
  it('opens its page here, and only ever a page of the app', () => {
    const b = fakeBrowser()
    const go = vi.fn()
    const off = onPushOpen(go)
    b.message({ type: 'splitpost-open', url: '/app/post/1?comment=2' })
    b.message({ type: 'splitpost-open', url: 'https://example.com/app' })
    b.message({ type: 'splitpost-open', url: '//example.com' })
    b.message({ type: 'other', url: '/app' })
    b.message(null)
    expect(go.mock.calls).toEqual([['/app/post/1?comment=2']])
    off()
    b.message({ type: 'splitpost-open', url: '/app' })
    expect(go).toHaveBeenCalledTimes(1)
  })
})

describe('the offer', () => {
  it('Not now for 30 days, twice is the last; answered is for good', () => {
    const t = 1_800_000_000_000
    expect(shouldOfferPush(t)).toBe(true)
    putOffPush(t)
    expect(shouldOfferPush(t + 29 * DAY)).toBe(false)
    expect(shouldOfferPush(t + 30 * DAY)).toBe(true)
    putOffPush(t + 30 * DAY)
    expect(shouldOfferPush(t + 900 * DAY)).toBe(false)
    window.localStorage.clear()
    pushAnswered()
    expect(shouldOfferPush(t)).toBe(false)
  })
  it('a broken note on the device means never', () => {
    window.localStorage.setItem(PUSH_ASK_KEY, 'x{')
    expect(shouldOfferPush()).toBe(false)
  })
})
