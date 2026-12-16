// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { useDesignV2 } from './designV2'

const css = readFileSync(join(__dirname, 'designV2.css'), 'utf8')

function token(name: string): string {
  const m = new RegExp(`--color-${name}:\\s*(#[0-9a-f]{6})`, 'i').exec(css)
  if (!m) throw new Error(`missing design_v2 token --color-${name}`)
  return m[1].toLowerCase()
}
/** WCAG 2.2 relative luminance and contrast ratio. */
function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

describe('SP-PRODUCT-004 Phase 2.1: design_v2 tokens', () => {
  it('apply only under data-design="v2", so the app is unchanged with the switch off', () => {
    const selectors = [...css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{/g)].map((m) => m[1].trim())
    expect(selectors.length).toBeGreaterThan(0)
    for (const s of selectors.filter((x) => !x.startsWith('@media'))) for (const part of s.split(',')) expect(part.trim().startsWith(":root[data-design='v2']"), part).toBe(true)
  })

  it('use the approved roles: cobalt identity, seafoam relationships, a cool white reading ground', () => {
    expect(token('sp-primary')).toBe('#2447a6')
    expect(token('brand-600')).toBe(token('sp-primary'))
    expect(token('sp-link')).toBe(token('sp-primary'))
    expect(token('sp-secondary')).toBe('#a8d9cf')
    expect(token('paper')).toBe('#f5f7fc')
    expect(token('sp-bg')).toBe(token('paper'))
    expect(token('card')).toBe('#ffffff')
    expect(token('sp-ink')).toBe('#0f172a')
    // Founder decision (Dec 15): one cobalt and one seafoam across the application, the official brand values.
    const brand = readFileSync(join(__dirname, '../index.css'), 'utf8')
    const official = (name: string) => new RegExp(`--color-${name}:\\s*(#[0-9a-f]{6})`, 'i').exec(brand)![1].toLowerCase()
    for (const name of ['sp-primary', 'sp-secondary', 'brand-600', 'brand-700', 'brand-50', 'sp-secondary-tint', 'sp-secondary-text']) expect(token(name), name).toBe(official(name))
    // Apricot (Connection Points) is not redefined.
    expect(css).not.toMatch(/--color-(sp-accent|spark-)/)
  })

  it('keep text readable (WCAG AA) on the new grounds', () => {
    const grounds = [token('paper'), token('card')]
    for (const g of grounds) {
      for (const t of ['sp-ink', 'ink-900', 'ink-700', 'ink-600', 'ink-500', 'muted', 'sp-muted', 'sp-link', 'brand-600', 'brand-700', 'ink-400']) {
        expect(contrast(token(t), g), `${t} on ${g}`).toBeGreaterThanOrEqual(4.5)
      }
    }
    expect(contrast('#ffffff', token('sp-primary')), 'white on cobalt').toBeGreaterThanOrEqual(4.5)
    expect(contrast('#ffffff', token('brand-700')), 'white on cobalt hover').toBeGreaterThanOrEqual(4.5)
    expect(contrast(token('sp-muted-on-dark'), token('sp-primary')), 'muted text on cobalt').toBeGreaterThanOrEqual(4.5)
    expect(contrast(token('sp-secondary-text'), token('sp-secondary-tint')), 'Clique chip text').toBeGreaterThanOrEqual(4.5)
    expect(contrast(token('sp-ink'), token('sp-secondary')), 'ink on seafoam').toBeGreaterThanOrEqual(4.5)
    expect(contrast(token('sp-identity-ink'), token('sp-topic-chip')), 'topic chip').toBeGreaterThanOrEqual(4.5)
  })

  it('SP-PRODUCT-004 2.7: every creator background keeps its text and cobalt emphasis readable (WCAG AA)', () => {
    for (const ground of ['card', 'sp-secondary-tint', 'brand-50']) {
      for (const t of ['sp-ink', 'sp-muted', 'brand-600']) expect(contrast(token(t), token(ground)), `${t} on ${ground}`).toBeGreaterThanOrEqual(4.5)
    }
    // Midnight turns the card's text light (designV2.css, [data-surface='midnight']).
    const midnight = css.slice(css.indexOf("[data-surface='midnight']"))
    // SP-PRODUCT-004A: cobalt text and links on midnight are the seafoam accent (no lavender), by reference to the token.
    const light = (name: string) => {
      const m = midnight.match(new RegExp(`--color-${name}:\\s*(#[0-9a-f]{6}|var\\(--color-([a-z0-9-]+)\\))`))!
      return m[2] ? token(m[2]) : m[1]
    }
    for (const t of ['sp-ink', 'sp-muted', 'brand-600', 'sp-link', 'text-primary', 'text-secondary']) expect(contrast(light(t), token('brand-900')), `${t} on midnight`).toBeGreaterThanOrEqual(4.5)
    expect(midnight).toMatch(/--sp-emphasis:\s*var\(--color-accent-2\)/)
    expect(contrast(token('accent-2'), token('brand-900')), 'emphasis on midnight').toBeGreaterThanOrEqual(4.5)
    expect(midnight).not.toMatch(/#b8c8ec|#c7d0ea/i)
  })
})

describe('useDesignV2', () => {
  afterEach(() => document.documentElement.removeAttribute('data-design'))

  it('marks the root only while the switch is on, and clears it when off or on leaving', () => {
    const { rerender, unmount } = renderHook(({ on }: { on: boolean | undefined }) => useDesignV2(on === undefined ? undefined : { ads: true, sharing: true, videoPosts: false, videoPlayback: true, photos: false, rewards: true, designV2: on }), {
      initialProps: { on: undefined as boolean | undefined },
    })
    expect(document.documentElement.hasAttribute('data-design')).toBe(false)
    rerender({ on: true })
    expect(document.documentElement.getAttribute('data-design')).toBe('v2')
    rerender({ on: false })
    expect(document.documentElement.hasAttribute('data-design')).toBe(false)
    rerender({ on: true })
    unmount()
    expect(document.documentElement.hasAttribute('data-design')).toBe(false)
  })
})
