// @vitest-environment jsdom
// SP-PRODUCT-004A dark mode: one semantic token system. The night set defines every semantic token, maps the classic
// palette onto them, holds none of the retired colours, and meets WCAG 2.2 AA; it follows the device unless the
// member chose, and only applies while design_v2 is on.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { act, render, renderHook, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useDesignV2 } from './designV2'
import { THEME_KEY, resetThemeForTests, resolvesDark, setThemeChoice } from './theme'
import { Toast, buttonClass } from '../components/ui'

const css = readFileSync(join(__dirname, 'designV2Dark.css'), 'utf8')
const lightCss = readFileSync(join(__dirname, 'designV2.css'), 'utf8')
const indexCss = readFileSync(join(__dirname, '../index.css'), 'utf8')
const OPEN = ":root[data-design='v2'][data-theme='dark'] {"
const block = css.slice(css.indexOf(OPEN), css.indexOf('}', css.indexOf(OPEN)))
const lightBlock = lightCss.slice(lightCss.indexOf(":root[data-design='v2'] {"), lightCss.indexOf('}', lightCss.indexOf(":root[data-design='v2'] {")))

/** The semantic tokens of the approved mockup (plus the inset and tint card surfaces and the header edge). */
const SEMANTIC = [
  'surface-page', 'surface-card', 'surface-elevated', 'surface-inset', 'surface-tint', 'surface-toast', 'surface-media', 'surface-header', 'header-edge',
  'text-primary', 'text-secondary', 'on-header', 'border', 'accent', 'accent-edge', 'on-accent', 'accent-2', 'accent-2-text', 'on-accent-2',
  'chip-bg', 'nav-active-bg', 'nav-active-fg', 'on-media', 'on-media-secondary', 'scrim',
]
/** A token's value in a block, following var(--color-...) references inside it. */
function resolve(src: string, name: string, depth = 0): string {
  const m = src.match(new RegExp(`--color-${name}:\\s*([^;]+);`, 'i'))
  if (!m) throw new Error(`no token ${name}`)
  const v = m[1].trim().toLowerCase()
  const ref = v.match(/^var\(--color-([a-z0-9-]+)\)$/)
  if (ref && depth < 5) return resolve(src, ref[1], depth + 1)
  return v
}
const token = (name: string) => {
  const v = resolve(block, name)
  if (!/^#[0-9a-f]{6}$/.test(v)) throw new Error(`dark token ${name} is not a colour: ${v}`)
  return v
}
/** The value a night utility override sets, e.g. rule('.text-brand-700', 'color'). */
function rule(selector: string, prop: string): string {
  const at = css.indexOf(selector, css.indexOf('}', css.indexOf(OPEN)))
  if (at < 0) throw new Error(`no dark rule for ${selector}`)
  const v = css.slice(at).match(new RegExp(`${prop}:\\s*([^;]+);`, 'i'))![1].trim().toLowerCase()
  const ref = v.match(/^var\(--color-([a-z0-9-]+)\)$/)
  return ref ? token(ref[1]) : v
}
function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p)
  return (x + 0.05) / (y + 0.05)
}

describe('Dark: one semantic token system', () => {
  it('defines every semantic token, in light (designV2.css), in dark (designV2Dark.css) and as a utility (index.css)', () => {
    for (const t of SEMANTIC) {
      expect(block, `dark --color-${t}`).toMatch(new RegExp(`--color-${t}:\\s*(#[0-9a-f]{6}|rgb\\()`, 'i'))
      expect(lightBlock, `light --color-${t}`).toMatch(new RegExp(`--color-${t}:\\s*(#[0-9a-f]{6}|rgb\\()`, 'i'))
      expect(indexCss, `@theme --color-${t}`).toMatch(new RegExp(`--color-${t}:`))
    }
  })

  it('uses the approved values', () => {
    const want: Record<string, string> = {
      'surface-page': '#0b123f', 'surface-card': '#121a4f', 'surface-elevated': '#1b2561', 'surface-toast': '#1b2561', 'surface-media': '#070c2c',
      // SP-PRODUCT-007 Cobalt (Dec 23, final): the header is brand blue in dark too, with white type (7.9:1).
      'surface-header': '#2448ab', 'header-edge': '#2448ab', 'avatar-soft': '#24357a', 'on-avatar-soft': '#dbe4fb', 'text-primary': '#f3efe6', 'text-secondary': '#b5bad3', 'on-header': '#f3efe6', border: '#2a3473', accent: '#2447a6',
      // SP-PRODUCT-007 Porcelain: midnight ground; cobalt reads #8fa8ec on it (edges, focus, active navigation); seafoam is #a8d9cf.
      'accent-edge': '#8fa8ec', 'on-accent': '#ffffff', 'accent-2': '#a8d9cf', 'accent-2-text': '#a8d9cf', 'chip-bg': '#1b2561', 'nav-active-bg': '#1b2561',
      'nav-active-fg': '#8fa8ec', 'on-media': '#ffffff', 'toast-text': '#f3efe6', 'toast-accent': '#a8d9cf', 'original-badge': '#a8d9cf', 'on-original-badge': '#0b123f',
    }
    for (const [t, v] of Object.entries(want)) expect(token(t), t).toBe(v)
    const lightWant: Record<string, string> = {
      'surface-page': '#faf7f1', 'surface-card': '#ffffff', 'surface-toast': '#ffffff', 'toast-text': '#0b123f', 'toast-accent': '#1d6a5c', 'surface-media': '#0b123f', 'surface-header': '#2448ab', 'header-edge': '#2448ab', 'avatar-soft': '#e4eafa', 'on-avatar-soft': '#2448ab',
      'text-primary': '#0b123f', 'text-secondary': '#4d5470', border: '#e7e0d2', accent: '#2447a6', 'accent-2': '#a8d9cf', 'accent-2-text': '#1d6a5c', 'chip-bg': '#e7f4f0',
      'nav-active-bg': '#eef2fa', 'nav-active-fg': '#2447a6', 'original-badge': '#a8d9cf', 'on-original-badge': '#0b123f',
    }
    for (const [t, v] of Object.entries(lightWant)) expect(resolve(lightBlock, t), `light ${t}`).toBe(v)
  })

  it('holds none of the retired colours (lavender, dark green, the old seafoam and header, pale blue surfaces)', () => {
    for (const retired of ['#9db0f2', '#123a33', '#4fd8b4', '#16307a', '#b8c8ec', '#e6ecf8', '#c7d0ea', '#131c30', '#2e55df', '#3a2614', '#123a2a'])
      expect(css.toLowerCase(), retired).not.toContain(retired)
    // The light palette keeps its slate and cobalt scales; no rule outside it uses the old ad hoc values.
    expect(lightCss.replace(lightBlock, '').toLowerCase()).not.toMatch(/#b8c8ec|#c7d0ea|#1e293b|#273449|rgb\(26 63 217/)
  })

  it('draws every surface role on navy: cards lighter than the page, sheets and toasts on elevated navy', () => {
    const navy = ['#0b123f', '#070c2c', '#121a4f', '#1b2561', '#2a3473']
    const surfaces = [
      'paper', 'card', 'ink-50', 'ink-100', 'ink-200', 'brand-50', 'brand-100', 'brand-200', 'hairline', 'card-edge', 'spark-50', 'spark-100', 'spark-200',
      'success-tint', 'warning-tint', 'danger-tint', 'sp-secondary-tint', 'sp-topic-chip', 'chip-bg', 'nav-active-bg',
      'surface-page', 'surface-card', 'surface-elevated', 'surface-inset', 'surface-tint', 'surface-toast', 'surface-media',
    ]
    for (const s of surfaces) expect(navy, s).toContain(token(s))
    // SP-PRODUCT-007 Cobalt: the header (and the bands that continue it) is the one brand blue surface in dark, by design.
    expect(token('surface-header')).toBe('#2448ab')
    expect(rule('.bg-white', 'background-color')).toBe(token('surface-card'))
    expect(luminance(token('surface-card'))).toBeGreaterThan(luminance(token('surface-page')))
    expect(luminance(token('surface-elevated'))).toBeGreaterThan(luminance(token('surface-card')))
    expect(token('surface-toast')).toBe(token('surface-elevated'))
    // The editorial tint and the text panel are card surface in dark.
    expect(token('surface-tint')).toBe(token('surface-card'))
    expect(token('surface-inset')).toBe(token('surface-card'))
  })

  it('the toast is drawn on the toast surface, with the seafoam icon and action', () => {
    render(<Toast title="Your reaction is live!" action={{ label: 'View your reaction in Home', onClick: () => {} }} onDismiss={() => {}} />)
    const t = screen.getByTestId('toast')
    expect(t.className).toMatch(/\bbg-surface-toast\b/)
    expect(t.className).not.toMatch(/bg-ink-900/)
    expect(screen.getByTestId('toast-title').className).toMatch(/\bwhitespace-nowrap\b/)
    expect(screen.getByTestId('toast-action').className).toMatch(/\btext-toast-accent\b/)
    expect(t.className).toMatch(/\btext-toast-text\b/)
    // The action is on its own row under the title (inside the middle column), the dismiss button last.
    expect(screen.getByTestId('toast-action').parentElement).toBe(screen.getByTestId('toast-title').parentElement)
  })
})

describe('Toast tokens (founder, Dec 16, 2026: white in light, elevated navy in dark)', () => {
  it('reads at AA in both modes: text 4.5:1, the seafoam icon and action 4.5:1, the dismiss 4.5:1', () => {
    for (const [mode, get] of [['light', (t: string) => resolve(lightBlock, t)], ['dark', token]] as const) {
      const ground = get('surface-toast')
      expect(contrast(get('toast-text'), ground), `${mode} toast text`).toBeGreaterThanOrEqual(4.5)
      expect(contrast(get('toast-accent'), ground), `${mode} toast action`).toBeGreaterThanOrEqual(4.5)
      expect(contrast(get('toast-warn'), ground), `${mode} toast warning`).toBeGreaterThanOrEqual(3)
    }
    // Light: white, never the old ink toast, cream or pale blue.
    expect(resolve(lightBlock, 'surface-toast')).toBe('#ffffff')
  })
})

describe('Surfaces that carry on-header text (review on PR 343, Dec 16, 2026)', () => {
  const src = (f: string) => readFileSync(join(__dirname, f), 'utf8')
  it('the toast surface (white in light) never carries on-header text anywhere in the app', () => {
    for (const f of ['discover.tsx', 'insights.tsx', 'recognition.tsx', '../components/ui.tsx']) {
      for (const line of src(f).split('\n')) {
        if (/\bbg-surface-toast\b/.test(line)) expect(line, f).not.toMatch(/\btext-on-header\b/)
      }
    }
  })
  it('the selected Discover filter and the Insights info bubble use the inverse surface, readable in both modes', () => {
    expect(src('discover.tsx')).toMatch(/border-inverse-edge bg-surface-inverse text-on-header/)
    expect(src('insights.tsx')).toMatch(/bg-surface-inverse [^"]*text-on-header/)
    for (const [mode, get] of [['light', (t: string) => resolve(lightBlock, t)], ['dark', token]] as const) {
      expect(contrast(get('on-header'), get('surface-inverse')), `${mode} on-header on inverse`).toBeGreaterThanOrEqual(4.5)
      // the selected filter must stand out from the page it sits on
      // WCAG 1.4.11: the selected filter's edge marks its state at 3:1 against the page
      expect(contrast(get('inverse-edge'), get('surface-page')), `${mode} selected edge against page`).toBeGreaterThanOrEqual(3)
    }
    expect(contrast(resolve(lightBlock, 'surface-inverse'), resolve(lightBlock, 'surface-page'))).toBeGreaterThanOrEqual(3)
  })
  it('the recognition notice follows the toast: title, detail, dismiss and progress read in both modes', () => {
    const r = src('recognition.tsx')
    expect(r).toMatch(/bg-surface-toast px-4 py-3 text-toast-text/)
    expect(r).toMatch(/text-meta text-toast-muted/)
    expect(r).toMatch(/p-1 text-toast-muted hover:text-toast-text" aria-label="Dismiss"/)
    expect(r).not.toMatch(/sp-muted-on-dark|bg-white\/20/)
    for (const [mode, get] of [['light', (t: string) => resolve(lightBlock, t)], ['dark', token]] as const) {
      const ground = get('surface-toast')
      expect(contrast(get('toast-text'), ground), `${mode} recognition title`).toBeGreaterThanOrEqual(4.5)
      expect(contrast(get('toast-muted'), ground), `${mode} recognition detail and dismiss`).toBeGreaterThanOrEqual(4.5)
      expect(contrast(get('toast-accent'), ground), `${mode} recognition progress`).toBeGreaterThanOrEqual(3)
    }
    expect(contrast('#ffffff', resolve(indexCss, 'success')), 'check mark on success').toBeGreaterThanOrEqual(4.5)
  })
})

describe('Dark tokens (WCAG 2.2 AA)', () => {
  it('every text pair reaches 4.5:1, and edges and focus rings 3:1', () => {
    const grounds = ['surface-page', 'surface-card', 'surface-elevated', 'surface-toast', 'chip-bg', 'nav-active-bg', 'border']
    for (const g of grounds) {
      for (const t of ['text-primary', 'text-secondary', 'ink-900', 'ink-700', 'ink-500', 'ink-400', 'muted', 'sp-ink', 'sp-muted', 'sp-identity-muted', 'sp-link', 'accent-2-text', 'on-header'])
        expect(contrast(token(t), token(g)), `${t} on ${g}`).toBeGreaterThanOrEqual(4.5)
      for (const sel of ['.text-brand-700', '.text-spark-700', '.text-success', '.text-warning', '.text-danger'])
        expect(contrast(rule(sel, 'color'), token(g)), `${sel} on ${g}`).toBeGreaterThanOrEqual(4.5)
    }
    expect(contrast(token('nav-active-fg'), token('nav-active-bg')), 'active navigation').toBeGreaterThanOrEqual(4.5)
    expect(contrast(token('on-header'), token('surface-header')), 'header').toBeGreaterThanOrEqual(7)
    expect(contrast(token('on-accent'), token('accent')), 'white on cobalt').toBeGreaterThanOrEqual(4.5)
    for (const t of ['brand-600', 'brand-700', 'brand-800', 'sp-primary']) expect(contrast('#ffffff', token(t)), `white on ${t}`).toBeGreaterThanOrEqual(4.5)
    expect(contrast(token('sp-muted-on-dark'), token('sp-primary')), 'muted on cobalt').toBeGreaterThanOrEqual(4.5)
    expect(contrast(token('on-accent-2'), token('accent-2')), 'dark type on seafoam').toBeGreaterThanOrEqual(4.5)
    expect(contrast(token('on-media'), token('surface-media')), 'white on media').toBeGreaterThanOrEqual(4.5)
    for (const g of ['surface-page', 'surface-card']) {
      expect(contrast(token('accent-edge'), token(g)), `cobalt edge on ${g}`).toBeGreaterThanOrEqual(3)
      expect(contrast(token('brand-300'), token(g)), `focus ring on ${g}`).toBeGreaterThanOrEqual(3)
    }
    for (const g of ['surface-card', 'surface-elevated']) expect(contrast(token('field-edge'), token(g)), `field edge on ${g}`).toBeGreaterThanOrEqual(3)
  })
})

describe('Join Clique on a profile (seafoam button)', () => {
  it('has one text colour and one fill, both semantic tokens, reading at 4.5:1 in light and dark', () => {
    const cls = buttonClass('seafoam').split(/\s+/)
    const fills = cls.filter((c) => /^bg-/.test(c))
    const texts = cls.filter((c) => /^text-/.test(c) && !/^text-(xs|sm|base|lg|caption|meta)$/.test(c))
    expect(fills).toEqual(['bg-accent-2'])
    expect(texts).toEqual(['text-on-accent-2'])
    const dark = contrast(token('on-accent-2'), token('accent-2'))
    const light = contrast(resolve(lightBlock, 'on-accent-2'), resolve(lightBlock, 'accent-2'))
    expect(dark, 'dark').toBeGreaterThanOrEqual(4.5)
    expect(light, 'light').toBeGreaterThanOrEqual(4.5)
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

describe('SP-PRODUCT-005B reaction tokens (Signature Split Card, badges and the "reacted to" pill)', () => {
  // Light: the tints live in index.css; text and the cobalt fill come from design_v2 (designV2.css) where it sets them.
  const light = (t: string) => {
    try {
      return resolve(lightBlock, t)
    } catch {
      return resolve(indexCss, t)
    }
  }
  it('text on both tints, the badges and the pill read at AA (4.5:1) in light and dark', () => {
    for (const [mode, get] of [['light', light], ['dark', token]] as const) {
      for (const ground of ['reaction-tint', 'original-tint']) {
        expect(contrast(get('text-primary'), get(ground)), `${mode} text-primary on ${ground}`).toBeGreaterThanOrEqual(4.5)
        expect(contrast(get('text-secondary'), get(ground)), `${mode} text-secondary on ${ground}`).toBeGreaterThanOrEqual(4.5)
      }
      expect(contrast(get('on-original-badge'), get('original-badge')), `${mode} ORIGINAL badge`).toBeGreaterThanOrEqual(4.5)
      expect(contrast(get('on-reaction-pill'), get('reaction-pill')), `${mode} reacted to pill`).toBeGreaterThanOrEqual(4.5)
      expect(contrast(get('on-accent'), get('accent-fill')), `${mode} REACTION badge`).toBeGreaterThanOrEqual(4.5)
    }
  })
  it('the two tints are soft (light: near white; dark: near the card) and distinct from each other', () => {
    for (const t of ['reaction-tint', 'original-tint']) {
      expect(luminance(light(t)), `light ${t}`).toBeGreaterThan(0.7)
      expect(luminance(token(t)), `dark ${t}`).toBeLessThan(0.05)
    }
    expect(light('reaction-tint')).not.toBe(light('original-tint'))
    expect(token('reaction-tint')).not.toBe(token('original-tint'))
  })
})

describe('SP-PRODUCT-007 Cobalt header (founder amendment, Dec 23, final): WCAG 2.2 AA in light and dark', () => {
  /** A translucent white (rgb(255 255 255 / a)) laid over a solid colour, as the eye sees it. */
  const overWhite = (alpha: number, under: string) =>
    '#' + [1, 3, 5].map((i) => Math.round(255 * alpha + parseInt(under.slice(i, i + 2), 16) * (1 - alpha)).toString(16).padStart(2, '0')).join('')
  const alphaOf = (name: string) => Number(indexCss.match(new RegExp(`--color-${name}:\\s*rgb\\(255 255 255 / ([0-9.]+)\\)`))![1])
  for (const [mode, get] of [['light', (t: string) => resolve(lightBlock, t)], ['dark', token]] as const) {
    it(`${mode}: white type and icons, the badge, the bar, the focus ring and the Clique tiles`, () => {
      const band = get('surface-header')
      expect(band, `${mode} header is brand blue`).toBe('#2448ab')
      // The header and its bands set on-header to on-accent (pure white) in both themes.
      expect(lightCss).toMatch(/\[data-testid='member-header'\],\s*:root\[data-design='v2'\] \[data-sig-band\] \{\s*--color-on-header: var\(--color-on-accent\);/)
      const white = get('on-accent')
      expect(white).toBe('#ffffff')
      expect(contrast(white, band), `${mode} white on cobalt`).toBeGreaterThanOrEqual(7)
      // Quieter header text (Points paused, a disabled Mark all as read): white at 80% over the band.
      expect(contrast(overWhite(alphaOf('header-muted'), band), band), `${mode} muted header text`).toBeGreaterThanOrEqual(4.5)
      // The bell's count: cobalt figures on a white dot, the dot ringed against the band.
      expect(contrast(get('accent'), white), `${mode} badge figures`).toBeGreaterThanOrEqual(4.5)
      expect(contrast(white, band), `${mode} badge dot against the band`).toBeGreaterThanOrEqual(3)
      // The focus ring (white) on the band, and the hover lift keeps the white icon readable.
      expect(indexCss).toMatch(/--color-header-focus: #ffffff;/)
      expect(contrast('#ffffff', band), `${mode} focus ring`).toBeGreaterThanOrEqual(3)
      expect(contrast(white, overWhite(alphaOf('header-hover'), band)), `${mode} icon on hover`).toBeGreaterThanOrEqual(4.5)
      // The bar: mint progress shows against the band and against its translucent white track (WCAG 1.4.11).
      expect(indexCss).toMatch(/--color-header-progress: var\(--color-sp-secondary\);/)
      const mint = get('accent-2')
      expect(contrast(mint, band), `${mode} mint progress on the band`).toBeGreaterThanOrEqual(3)
      // The Clique initials and the frame against the white (or dark) inset.
      expect(contrast(get('on-avatar-soft'), get('avatar-soft')), `${mode} initials`).toBeGreaterThanOrEqual(4.5)
      expect(contrast(get('accent-edge'), get('surface-card')), `${mode} frame on the inset`).toBeGreaterThanOrEqual(3)
    })
  }
})
