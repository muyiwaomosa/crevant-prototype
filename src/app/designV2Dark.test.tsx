// @vitest-environment jsdom
// SP-PRODUCT-004 dark mode: the night set meets WCAG AA, follows the device unless the member chose, and only
// applies while design_v2 is on.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useDesignV2 } from './designV2'
import { THEME_KEY, resetThemeForTests, resolvesDark, setThemeChoice } from './theme'

const css = readFileSync(join(__dirname, 'designV2Dark.css'), 'utf8')
const block = css.slice(css.indexOf(":root[data-design='v2'][data-theme='dark'] {"), css.indexOf('}', css.indexOf(":root[data-design='v2'][data-theme='dark'] {")))
function token(name: string): string {
  const m = block.match(new RegExp(`--color-${name}:\\s*(#[0-9a-f]{6})`, 'i'))
  if (!m) throw new Error(`no dark token ${name}`)
  return m[1]
}
/** The value a night utility override sets, e.g. rule('.text-brand-700', 'color'). */
function rule(selector: string, prop: string): string {
  const at = css.indexOf(`[data-theme='dark'] ${selector}`)
  if (at < 0) throw new Error(`no dark rule for ${selector}`)
  const m = css.slice(at).match(new RegExp(`${prop}:\\s*(#[0-9a-f]{6})`, 'i'))
  return m![1]
}
function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p)
  return (x + 0.05) / (y + 0.05)
}

describe('Dark tokens (WCAG AA)', () => {
  it('every text pair reaches 4.5:1, and focus rings 3:1', () => {
    const grounds = ['paper', 'card', 'ink-50']
    for (const g of grounds) {
      for (const t of ['ink-900', 'ink-800', 'ink-700', 'ink-600', 'ink-500', 'muted', 'sp-ink', 'sp-muted', 'sp-identity-muted', 'sp-link', 'sp-secondary'])
        expect(contrast(token(t), token(g)), `${t} on ${g}`).toBeGreaterThanOrEqual(4.5)
      for (const sel of ['.text-brand-700', '.text-spark-700', '.text-success', '.text-warning', '.text-danger'])
        expect(contrast(rule(sel, 'color'), token(g)), `${sel} on ${g}`).toBeGreaterThanOrEqual(4.5)
    }
    // Tints behind text.
    expect(contrast(rule('.text-brand-700', 'color'), token('brand-50')), 'cobalt text on cobalt tint').toBeGreaterThanOrEqual(4.5)
    expect(contrast(rule('.text-brand-700', 'color'), token('brand-100')), 'cobalt text on deeper tint').toBeGreaterThanOrEqual(4.5)
    expect(contrast(token('sp-secondary-text'), token('sp-secondary-tint')), 'seafoam chip').toBeGreaterThanOrEqual(4.5)
    expect(contrast(rule('.text-spark-700', 'color'), token('spark-50')), 'apricot on apricot tint').toBeGreaterThanOrEqual(4.5)
    expect(contrast(rule('.text-success', 'color'), token('success-tint')), 'success note').toBeGreaterThanOrEqual(4.5)
    expect(contrast(rule('.text-warning', 'color'), token('warning-tint')), 'warning note').toBeGreaterThanOrEqual(4.5)
    expect(contrast(rule('.text-danger', 'color'), token('danger-tint')), 'error note').toBeGreaterThanOrEqual(4.5)
    // Cobalt surfaces with white or light type.
    for (const t of ['brand-600', 'brand-700', 'brand-800', 'sp-primary']) expect(contrast('#ffffff', token(t)), `white on ${t}`).toBeGreaterThanOrEqual(4.5)
    expect(contrast('#ffffff', rule("[data-testid='member-header']", 'background-color')), 'header').toBeGreaterThanOrEqual(7)
    expect(contrast(token('sp-muted-on-dark'), token('sp-primary')), 'muted on cobalt').toBeGreaterThanOrEqual(4.5)
    expect(contrast(rule('.text-paper', 'color'), token('brand-600')), 'paper text on cobalt').toBeGreaterThanOrEqual(4.5)
    expect(contrast(token('paper'), token('sp-secondary')), 'dark type on seafoam').toBeGreaterThanOrEqual(4.5)
    for (const g of ['paper', 'card']) expect(contrast(token('brand-300'), token(g)), `focus ring on ${g}`).toBeGreaterThanOrEqual(3)
  })
})

describe('Theme choice', () => {
  let dark = false
  const listeners = new Set<() => void>()
  beforeEach(() => {
    dark = false
    window.localStorage.clear()
    resetThemeForTests()
    vi.stubGlobal('matchMedia', (q: string) => ({
      matches: q.includes('dark') ? dark : false,
      media: q,
      addEventListener: (_: string, l: () => void) => listeners.add(l),
      removeEventListener: (_: string, l: () => void) => listeners.delete(l),
    }))
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    document.documentElement.removeAttribute('data-theme')
  })
  const root = () => document.documentElement.getAttribute('data-theme')

  it('resolves: Match device follows the device; Light and Dark override it', () => {
    expect(resolvesDark('system', true)).toBe(true)
    expect(resolvesDark('system', false)).toBe(false)
    expect(resolvesDark('light', true)).toBe(false)
    expect(resolvesDark('dark', false)).toBe(true)
  })

  it('with design_v2 on, follows the device by default, live, and the member\'s choice over it; kept on this device', () => {
    const { unmount } = renderHook(() => useDesignV2({ designV2: true } as never))
    expect(root()).toBeNull()
    act(() => {
      dark = true
      for (const l of listeners) l()
    })
    expect(root()).toBe('dark')
    act(() => setThemeChoice('light'))
    expect(root()).toBeNull()
    expect(window.localStorage.getItem(THEME_KEY)).toBe('light')
    act(() => setThemeChoice('dark'))
    expect(root()).toBe('dark')
    act(() => setThemeChoice('system'))
    expect(window.localStorage.getItem(THEME_KEY)).toBeNull()
    expect(root()).toBe('dark')
    unmount()
    expect(root()).toBeNull()
  })

  it('never applies without design_v2, even when the member chose Dark', () => {
    act(() => setThemeChoice('dark'))
    renderHook(() => useDesignV2({ designV2: false } as never))
    expect(root()).toBeNull()
  })
})
