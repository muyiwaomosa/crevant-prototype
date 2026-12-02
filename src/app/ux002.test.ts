// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { PHOTO_RATIO_MAX, PHOTO_RATIO_MIN, photoFrame } from './media'
import { TEXT_TILE_TONES, textTileTone } from './discover'
import { SESSION_STORAGE_PREFIX, clearSessionCaches, registerSessionCache } from './sessionCaches'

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

/** WCAG relative luminance contrast. */
function contrast(a: string, b: string) {
  const lum = (hex: string) => {
    const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]
  }
  const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m)
  return (x + 0.05) / (y + 0.05)
}

describe('UX-38: branded text tiles', () => {
  it('use cobalt, ivory and seafoam grounds, each with ink that reads at AA or better', () => {
    expect(TEXT_TILE_TONES.map((t) => t.name)).toEqual(['cobalt', 'ivory', 'seafoam'])
    for (const t of TEXT_TILE_TONES) expect(contrast(t.bg, t.fg)).toBeGreaterThanOrEqual(4.5)
  })
  it('a post keeps its ground everywhere, and all three are used', () => {
    expect(textTileTone('p001')).toBe(textTileTone('p001'))
    const seen = new Set(Array.from({ length: 30 }, (_, i) => textTileTone(`p${i}`).name))
    expect(seen.size).toBe(3)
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
