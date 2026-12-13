// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { PHOTO_RATIO_MAX, PHOTO_RATIO_MIN, photoFrame } from './media'
import { SESSION_STORAGE_PREFIX, claimSessionCaches, clearSessionCaches, registerSessionCache } from './sessionCaches'

describe('UX-35: photoFrame', () => {
  it('keeps the stored ratio between 4:5 and 1.91:1 and says when it was held', () => {
    expect(photoFrame(1080, 1080)).toEqual({ ratio: 1, clamped: false })
    expect(photoFrame(1600, 1200)).toEqual({ ratio: 4 / 3, clamped: false })
    expect(photoFrame(1200, 1500)).toEqual({ ratio: 0.8, clamped: false })
    expect(photoFrame(1910, 1000)).toEqual({ ratio: 1.91, clamped: false })
    expect(photoFrame(900, 1600)).toEqual({ ratio: PHOTO_RATIO_MIN, clamped: true })
    expect(photoFrame(4000, 1000)).toEqual({ ratio: PHOTO_RATIO_MAX, clamped: true })
  })
  it('falls back to 4:3 (whole photo inside) without usable dimensions', () => {
    for (const [w, h] of [[0, 0], [null, 900], [1200, undefined], [Number.NaN, 10], [-5, 10]] as const) expect(photoFrame(w, h)).toEqual({ ratio: 4 / 3, clamped: true })
  })
})

describe('UX-39: clearSessionCaches', () => {
  it('clears every registered cache and only the members area’s session storage', () => {
    let a = 1
    let b = 1
    const offA = registerSessionCache(() => (a = 0))
    const offBad = registerSessionCache(() => {
      throw new Error('one cache failing never keeps the others')
    })
    const offB = registerSessionCache(() => (b = 0))
    window.sessionStorage.setItem(`${SESSION_STORAGE_PREFIX}discover.scroll.x`, '10')
    window.sessionStorage.setItem('something.else', 'kept')
    clearSessionCaches()
    expect([a, b]).toEqual([0, 0])
    expect(window.sessionStorage.getItem(`${SESSION_STORAGE_PREFIX}discover.scroll.x`)).toBeNull()
    expect(window.sessionStorage.getItem('something.else')).toBe('kept')
    offA()
    offB()
    offBad()
    a = 1
    clearSessionCaches()
    expect(a).toBe(1)
  })
})

describe('UX-39 / SP-PRODUCT-004: claimSessionCaches', () => {
  const key = `${SESSION_STORAGE_PREFIX}discover.scroll.x`
  it('keeps the same account\'s caches on a page load and clears another account\'s', () => {
    window.sessionStorage.clear()
    let cleared = 0
    const off = registerSessionCache(() => (cleared += 1))
    claimSessionCaches('a')
    expect(cleared).toBe(0)
    window.sessionStorage.setItem(key, '10')
    // A refresh: the same account becomes known again, and its caches stay.
    claimSessionCaches('a')
    expect(window.sessionStorage.getItem(key)).toBe('10')
    expect(cleared).toBe(0)
    // Another account in the same tab never sees them.
    claimSessionCaches('b')
    expect(window.sessionStorage.getItem(key)).toBeNull()
    expect(cleared).toBe(1)
    off()
    window.sessionStorage.clear()
  })
  it('clears caches that no account claimed (left by an older version)', () => {
    window.sessionStorage.clear()
    window.sessionStorage.setItem(key, '10')
    claimSessionCaches('a')
    expect(window.sessionStorage.getItem(key)).toBeNull()
    expect(window.sessionStorage.getItem(`${SESSION_STORAGE_PREFIX}owner`)).toBe('a')
    window.sessionStorage.clear()
  })
})
