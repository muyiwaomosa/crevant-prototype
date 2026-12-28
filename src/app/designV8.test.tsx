// @vitest-environment jsdom
// v8 redesign, foundation (design_v3): the token layer only under design_v3, every token text/background pair at AA
// (the prototype's contrast8.py list), reduced motion, 44px targets and focus rings, the shell in both skins against the
// real members area, design_v3 off unchanged, and the shared primitives ("stories", not yet on any screen).
import * as React from 'react'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import axe from 'axe-core'
import { Heart, MessageCircle, MoreHorizontal, Play, Settings } from 'lucide-react'
import { AuthProvider } from '../auth/AuthProvider'
import MemberRoutes from './MemberRoutes'
import { clearLoadCache } from './loadCache'
import { clearSessionCaches } from './sessionCaches'
import type { AppApi, Features } from './api'
import { DESIGN_ATTRIBUTE, DESIGN_V3_ATTRIBUTE, V8_GROUND } from './designV2'
import { THEME_ATTRIBUTE, THEME_KEY, resetThemeForTests } from './theme'
import { V8_DARK_BLOCKS, V8_INK, V8_LIGHT_BLOCKS, V8_WHITE, contrastRatio, mixHex } from './v8Colour'
import { V8Capsule, V8Chip, V8ColourBlock, V8Count, V8Counts, V8GlassButton, V8Pill, V8ReactPill, V8Sheet, v8FieldStyle } from './v8Primitives'

const css = readFileSync(join(__dirname, 'designV8.css'), 'utf8')
const v3css = readFileSync(join(__dirname, 'designV3.css'), 'utf8')
const designV2Ts = readFileSync(join(__dirname, 'designV2.ts'), 'utf8')
const bare = css.replace(/\/\*[\s\S]*?\*\//g, '')

/** Every declaration block with exactly this selector, joined (the light tokens are in two blocks). */
function blocks(selector: string): string {
  const out: string[] = []
  let from = 0
  for (;;) {
    const i = bare.indexOf(`\n${selector} {`, from)
    if (i < 0) break
    out.push(bare.slice(i, bare.indexOf('}', i)))
    from = i + 1
  }
  if (!out.length) throw new Error(`missing block ${selector}`)
  return out.join('\n')
}
const LIGHT = blocks(':root[data-design-v3]')
const DARK = blocks(":root[data-design-v3][data-theme='dark']")
/** A token's value in a skin: the dark block first (for dark), then the shared/light blocks; var() followed. */
function token(skin: 'light' | 'dark', name: string): string {
  const read = (b: string) => new RegExp(`(?:^|[;{\\s])${name}:\\s*([^;]+);`).exec(b)?.[1].trim()
  const v = (skin === 'dark' ? read(DARK) : undefined) ?? read(LIGHT)
  if (!v) throw new Error(`missing token ${name} (${skin})`)
  const ref = /^var\((--[a-z0-9-]+)\)$/.exec(v)
  return ref ? token(skin, ref[1]) : v.toLowerCase()
}
/** A solid colour, or a translucent one laid over `under`. */
function solid(value: string, under: string): string {
  const m = /^rgb\((\d+) (\d+) (\d+) \/ ([\d.]+)\)$/.exec(value)
  if (!m) return value
  const hex = `#${[m[1], m[2], m[3]].map((n) => Number(n).toString(16).padStart(2, '0')).join('')}`
  return mixHex(under, hex, Number(m[4]))
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  document.documentElement.removeAttribute(DESIGN_V3_ATTRIBUTE)
  document.documentElement.removeAttribute(DESIGN_ATTRIBUTE)
  document.documentElement.removeAttribute(THEME_ATTRIBUTE)
})

describe('the v8 token layer', () => {
  it('applies only under design_v3: every selector starts with :root[data-design-v3]', () => {
    const selectors = [...bare.matchAll(/([^{}]+)\{/g)].map((m) => m[1].trim()).filter((s) => !s.startsWith('@'))
    expect(selectors.length).toBeGreaterThan(60)
    for (const s of selectors) {
      if (/^(from|to|\d+%)$/.test(s)) continue
      for (const part of s.split(',').map((x) => x.trim())) expect(part.startsWith(':root[data-design-v3]'), part).toBe(true)
    }
    // Keyframes are named v8-* (no clash with the app's own).
    for (const m of bare.matchAll(/@keyframes ([\w-]+)/g)) expect(m[1]).toMatch(/^v8-/)
  })

  it('is imported after designV3.css, by the same gate (useDesignV2), and loads no font or file of its own', () => {
    const v3 = designV2Ts.indexOf("import './designV3.css'")
    const v8 = designV2Ts.indexOf("import './designV8.css'")
    expect(v3).toBeGreaterThan(-1)
    expect(v8).toBeGreaterThan(v3)
    // Archivo is the bundled @fontsource-variable/archivo (boot.tsx); nothing here fetches a font or any file.
    expect(bare).not.toMatch(/@font-face|@import|url\(/)
    expect(bare).not.toMatch(/https?:/)
    for (const m of bare.matchAll(/--v8-font-[a-z]+:\s*([^;]+);/g)) expect(m[1]).toMatch(/^'(Inter|Archivo) Variable'/)
  })

  it('carries the approved palette in both skins', () => {
    const want: Record<string, [string, string]> = {
      '--v8-bg': ['#f3f6fc', '#123566'],
      '--v8-ink': ['#101a36', '#ffffff'],
      '--v8-ink2': ['#4a5270', '#c3d2ec'],
      '--v8-surf': ['#f3f4f8', '#1c4680'],
      '--v8-link': ['#2447a6', '#ffd166'],
      '--v8-focus': ['#2447a6', '#ffd166'],
      '--v8-primary': ['#2447a6', '#ffffff'],
      '--v8-primaryt': ['#ffffff', '#101a36'],
      '--v8-tba': ['#2447a6', '#ffffff'],
    }
    for (const [name, [light, dark]] of Object.entries(want)) {
      expect(token('light', name), name).toBe(light)
      expect(token('dark', name), name).toBe(dark)
    }
    for (const [name, hex] of Object.entries({ '--v8-cobalt': '#2447a6', '--v8-coral': '#ff6b4a', '--v8-saffron': '#ffc233', '--v8-seafoam': '#a8d9cf', '--v8-violet': '#6d5bd0', '--v8-navy': '#101a36' }))
      expect(token('light', name)).toBe(hex)
    // The post block palette is the colour utility's, in the same order.
    V8_LIGHT_BLOCKS.forEach((b, i) => {
      expect(token('light', `--v8-block-${i + 1}`)).toBe(b.field.toLowerCase())
      expect(token('light', `--v8-block-${i + 1}-text`)).toBe(b.text.toLowerCase())
      expect(token('light', `--v8-block-${i + 1}-strip`)).toBe(b.strip.toLowerCase())
      expect(token('light', `--v8-block-${i + 1}-pill`)).toBe(b.pill.toLowerCase())
    })
    V8_DARK_BLOCKS.forEach((b, i) => expect(token('light', `--v8-dark-field-${i + 1}`)).toBe(b.field.toLowerCase()))
    // Radii, spacing, motion and glass exist.
    for (const t of ['--v8-r-xs', '--v8-r-s', '--v8-r-m', '--v8-r-l', '--v8-r-xl', '--v8-r-pill', '--v8-s1', '--v8-s2', '--v8-s3', '--v8-s4', '--v8-s5', '--v8-s6', '--v8-s8', '--v8-spring', '--v8-ease', '--v8-dur-xs', '--v8-dur-s', '--v8-dur-m', '--v8-dur-l', '--v8-dur-xl', '--v8-glass-blur', '--v8-glass-blur-bar', '--v8-pcsh', '--v8-tbsh'])
      expect(() => token('light', t), t).not.toThrow()
    expect(token('light', '--v8-r-xl')).toBe('34px')
  })

  it('replaces the design_v3 look: its ground, card, ink, line, link and ring tokens point at v8 in both skins', () => {
    for (const skin of ['light', 'dark'] as const) {
      expect(token(skin, '--sp3-ground')).toBe(token(skin, '--v8-bg'))
      expect(token(skin, '--sp3-card')).toBe(token(skin, '--v8-surf'))
      expect(token(skin, '--sp3-ink')).toBe(token(skin, '--v8-ink'))
      expect(token(skin, '--sp3-link')).toBe(token(skin, '--v8-link'))
      expect(token(skin, '--sp3-ring')).toBe(token(skin, '--v8-focus'))
    }
    expect(V8_GROUND).toEqual({ light: token('light', '--v8-bg'), dark: token('dark', '--v8-bg') })
    // designV3.css is left as it was (its own tests still describe it); v8 overrides it from this file.
    expect(v3css).not.toMatch(/--v8-/)
  })

  it('turns all motion off with reduced motion, and every transition and animation uses the duration tokens', () => {
    const i = bare.indexOf('@media (prefers-reduced-motion: reduce)')
    expect(i).toBeGreaterThan(-1)
    const reduced = bare.slice(i, bare.indexOf('\n}\n', i))
    for (const t of ['--v8-dur-xs', '--v8-dur-s', '--v8-dur-m', '--v8-dur-l', '--v8-dur-xl']) expect(reduced).toMatch(new RegExp(`${t}:\\s*0s;`))
    expect(reduced).toMatch(/animation:\s*none !important/)
    expect(reduced).toMatch(/transition:\s*none !important/)
    for (const m of bare.matchAll(/(?:transition|animation):([^;]+);/g)) {
      if (/none/.test(m[1])) continue
      expect(m[1], m[0]).not.toMatch(/(^|[\s,])\d*\.?\d+m?s\b/)
      expect(m[1], m[0]).toMatch(/var\(--v8-dur-/)
    }
  })
})

describe('AA for every token text/background pair (prototype contrast8.py)', () => {
  type Pair = [skin: string, what: string, fg: string, bg: string, large?: boolean]
  const W = '#FFFFFF'
  const INK = '#101A36'
  const over = mixHex
  const pairs: Pair[] = []
  const add = (skin: string, what: string, fg: string, bg: string, large = false) => pairs.push([skin, what, fg, bg, large])

  // Light.
  {
    const s = 'light'
    const BG = W
    const SUN = '#F3F4F8'
    for (const [n, c] of [['ink', INK], ['ink2 #4A5270', '#4A5270'], ['ink3 #5C6480', '#5C6480'], ['link cobalt', '#2447A6'], ['kick #B1361C', '#B1361C']]) {
      add(s, `${n} on white`, c, BG)
      add(s, `${n} on #F3F4F8 (search, rows, notes, comments)`, c, SUN)
    }
    add(s, 'tab inactive #4A5270 on glass bar (white 84%)', '#4A5270', W)
    add(s, 'tab active cobalt on bar', '#2447A6', W)
    add(s, 'header glass: ink on white 86% over coral block (worst scroll case)', INK, over('#FF6B4A', W, 0.86))
    add(s, 'header glass: ink2 on white 86% over cobalt block', '#4A5270', over('#2447A6', W, 0.86))
    add(s, 'Clique capsule: ink on white', INK, W)
    add(s, 'Clique capsule "9 new" #B1361C on white', '#B1361C', W)
    const LOUD: Array<[string, string, string, [string, number]]> = [
      ['#2447A6', W, '#1E3A88', ['#000000', 0.2]],
      ['#FF6B4A', INK, '#FFA997', [W, 0.45]],
      ['#FFC233', INK, '#FFDC8C', [W, 0.45]],
      ['#A8D9CF', INK, '#CDE9E3', [W, 0.5]],
      ['#6D5BD0', W, '#594BAB', ['#000000', 0.2]],
    ]
    for (const [f, t, fs, [pc, pa]] of LOUD) {
      add(s, `block ${f}: text`, t, f)
      add(s, `  strip ${fs}`, t, fs)
      add(s, '  pill/chip on block', t, over(f, pc, pa))
      add(s, '  pill inside strip ("Add your reaction")', t, over(fs, pc, pa))
    }
    for (const c of ['#A8D9CF', '#FFC233', '#FF6B4A']) add(s, `capsule badge navy on ring ${c}`, INK, c)
    add(s, 'React pill / Follow / 50-50 chip: navy on white', INK, W)
    add(s, 'primary button white on cobalt', W, '#2447A6')
    add(s, 'secondary button ink on #F3F4F8', INK, SUN)
    for (const c of ['#2447A6', '#FF6B4A', '#E0A100', '#2B9A84', '#6D5BD0']) add(s, `interest pill ink on ${c} 22% tint`, INK, over(W, c, 0.22))
    add(s, 'pill "For you" white on ink', W, INK)
    add(s, 'My Split ring card white on cobalt', W, '#2447A6')
    add(s, '"+86 this week" navy on saffron', INK, '#FFC233')
    for (const c of ['#FFC233', '#A8D9CF', '#FF6B4A', '#6D5BD0', '#2447A6']) add(s, `list tile icon on ${c}`, c === '#6D5BD0' || c === '#2447A6' ? W : INK, c, true)
    add(s, 'podium numerals navy on seafoam/saffron/coral', INK, '#A8D9CF', true)
    add(s, 'activity unread row: ink on cobalt 8%', INK, over(W, '#2447A6', 0.08))
    add(s, 'activity unread row: ink2 on cobalt 8%', '#4A5270', over(W, '#2447A6', 0.08))
    add(s, 'toast white on navy', W, INK)
    add(s, 'welcome: cobalt headline on white', '#2447A6', W, true)
    add(s, 'welcome: fine print #5C6480 on white', '#5C6480', W)
  }
  // Dark.
  {
    const s = 'dark'
    const BG = '#123566'
    for (const [n, c] of [['white', W], ['ink2 #C3D2EC', '#C3D2EC'], ['ink3 #B4C4E2', '#B4C4E2'], ['link/kick saffron #FFD166', '#FFD166']]) {
      add(s, `${n} on ground #123566`, c, BG)
      add(s, `${n} on surface #1C4680`, c, '#1C4680')
      add(s, `${n} on sheet #163E75`, c, '#163E75')
    }
    add(s, 'ink2 on input white 10% over ground', '#C3D2EC', over(BG, W, 0.1))
    add(s, 'white on header button white 12%', W, over(BG, W, 0.12))
    add(s, 'tab inactive #B3BDD6 on bar rgba(8,16,36,.82)', '#B3BDD6', over(BG, '#081024', 0.82))
    add(s, 'seg inactive ink2 on rgba(0,0,0,.22) over ground', '#C3D2EC', over(BG, '#000000', 0.22))
    add(s, 'seg active / pill active navy on white', INK, W)
    add(s, 'primary button navy on white', INK, W)
    add(s, 'activity unread: white on saffron 8%', W, over(BG, '#FFD166', 0.08))
    add(s, 'activity unread: ink2 on saffron 8%', '#C3D2EC', over(BG, '#FFD166', 0.08))
    for (const c of ['#FF6B4A', '#FFC233', '#2FD39A', '#A796FF', '#7FB8FF']) add(s, `interest pill white on ${c} 22% tint`, W, over(BG, c, 0.22))
    for (const c of ['#2160C0', '#D34022', '#15845A', '#6D4ACB', '#B0481C', '#2373D9']) add(s, `fixed accent field ${c}: white`, W, c)
    add(s, 'ring card white on violet end #6D5BD0', W, '#6D5BD0')
    add(s, 'ring card white on cobalt end', W, '#2447A6')
    add(s, 'Clique capsule navy on white (both skins)', INK, W)
    add(s, 'welcome: seafoam headline on #101A36', '#A8D9CF', '#101A36', true)
    add(s, 'welcome: body #C3D2EC on #101A36', '#C3D2EC', '#101A36')
    add(s, 'welcome: fine print #B4C4E2 on #101A36', '#B4C4E2', '#101A36')
  }
  // Both: text over photos (worst case, over pure white).
  add('both', 'Support preview tag navy on saffron', INK, '#FFC233')
  add('both', 'white on photo chip rgba(10,14,30,.58) over pure white (worst case)', W, over(W, '#0A0E1E', 0.58))
  add('both', 'white on video badge rgba(10,14,30,.7) over pure white', W, over(W, '#0A0E1E', 0.7))
  add('both', 'white on kicker chip rgba(10,14,30,.6) over pure white', W, over(W, '#0A0E1E', 0.6))
  add('both', 'white on clear back button rgba(10,14,30,.5) over pure white (icon)', W, over(W, '#0A0E1E', 0.5), true)

  it('ports the prototype list in full', () => {
    expect(pairs.length).toBeGreaterThanOrEqual(100)
  })
  it.each(pairs)('%s: %s', (_skin, what, fg, bg, large) => {
    expect(contrastRatio(fg, bg), `${what} [${fg} on ${bg}]`).toBeGreaterThanOrEqual(large ? 3 : 4.5)
  })

  it('the tokens in designV8.css themselves: text on the ground, surfaces, glass and controls, both skins', () => {
    for (const skin of ['light', 'dark'] as const) {
      const bg = token(skin, '--v8-bg')
      const grounds = {
        ground: bg,
        surface: token(skin, '--v8-surf'),
        sunken: token(skin, '--v8-sunken'),
        sheet: token(skin, '--v8-sheet'),
        'header glass': solid(token(skin, '--v8-topbg'), bg),
        'header button': solid(token(skin, '--v8-btn'), solid(token(skin, '--v8-topbg'), bg)),
      }
      for (const [gname, g] of Object.entries(grounds))
        for (const t of ['--v8-ink', '--v8-ink2', '--v8-ink3', '--v8-link', '--v8-kick']) expect(contrastRatio(token(skin, t), g), `${skin}: ${t} on ${gname}`).toBeGreaterThanOrEqual(4.5)
      // The bar, over the ground (a translucent glass: the worst case is the lightest thing scrolling under it).
      const bar = solid(token(skin, '--v8-tbbg'), skin === 'light' ? '#2447A6' : bg)
      for (const t of ['--v8-tbi', '--v8-tba']) expect(contrastRatio(token(skin, t), bar), `${skin}: ${t} on the bar`).toBeGreaterThanOrEqual(4.5)
      // The focus ring is 3:1 on the ground, the header and the bar.
      for (const g of [bg, grounds['header glass'], bar]) expect(contrastRatio(token(skin, '--v8-focus'), g), `${skin}: focus ring`).toBeGreaterThanOrEqual(3)
      // Buttons, the bell's count, the counts in the Clique.
      expect(contrastRatio(token(skin, '--v8-primaryt'), token(skin, '--v8-primary'))).toBeGreaterThanOrEqual(4.5)
      expect(contrastRatio(token(skin, '--v8-sect'), solid(token(skin, '--v8-sec'), bg))).toBeGreaterThanOrEqual(4.5)
      expect(contrastRatio(token(skin, '--v8-dot-text'), token(skin, '--v8-dot'))).toBeGreaterThanOrEqual(4.5)
      expect(contrastRatio(token(skin, '--v8-cntt'), token(skin, '--v8-cnt'))).toBeGreaterThanOrEqual(4.5)
      expect(contrastRatio(token(skin, '--v8-segont'), token(skin, '--v8-segon'))).toBeGreaterThanOrEqual(4.5)
      // The design_v2 text tokens, re-pointed, on the re-pointed card.
      for (const t of ['--color-muted', '--color-text-secondary', '--color-ink-400', '--color-ink-500']) expect(contrastRatio(token(skin, t), token(skin, '--color-card')), `${skin}: ${t} on the card`).toBeGreaterThanOrEqual(4.5)
    }
    // v8.1, the light skin's tinted ground; v8.2, a visible brand mesh (cobalt, seafoam, saffron and coral): every text
    // token keeps AA on the deepest point of the fixed mesh (each of its colour layers laid over the ground at its
    // strongest, all at once: the worst case wherever they overlap).
    const mesh = token('light', '--v8-mesh')
    const layers = [...mesh.matchAll(/rgb\((\d+) (\d+) (\d+) \/ ([\d.]+)\)/g)].filter((m) => Number(m[4]) > 0)
    expect(layers.length).toBeGreaterThanOrEqual(4)
    // The brand's colours, each in it: cobalt, seafoam, saffron, coral.
    for (const rgb of ['36 71 166', '168 217 207', '255 194 51', '255 107 74']) expect(layers.some((m) => `${m[1]} ${m[2]} ${m[3]}` === rgb), rgb).toBe(true)
    // Soft, never a flood: no layer above 60% (seafoam, the lightest), the dark cobalt at most 15%.
    for (const m of layers) expect(Number(m[4]), 'a soft mesh').toBeLessThanOrEqual(0.6)
    for (const m of layers.filter((x) => x[1] === '36')) expect(Number(m[4]), 'cobalt kept light').toBeLessThanOrEqual(0.15)
    const deepest = layers.reduce((g, m) => solid(`rgb(${m[1]} ${m[2]} ${m[3]} / ${m[4]})`, g), token('light', '--v8-bg'))
    expect(deepest).not.toBe(token('light', '--v8-bg'))
    for (const t of ['--v8-ink', '--v8-ink2', '--v8-ink3', '--v8-link', '--v8-kick', '--color-muted', '--color-text-secondary'])
      expect(contrastRatio(token('light', t), deepest), `light: ${t} on the deepest point of the wash ${deepest}`).toBeGreaterThanOrEqual(4.5)
    // The bar and the focus ring over it too.
    expect(contrastRatio(token('light', '--v8-focus'), deepest)).toBeGreaterThanOrEqual(3)
    // Dark keeps its flat navy; the wash is fixed (never scrolls, never bands) and only in the light skin.
    expect(token('dark', '--v8-mesh')).toBe('none')
    expect(bare).toMatch(/:root\[data-design-v3\] body::before \{[^}]*position: fixed;[^}]*z-index: -1;[^}]*pointer-events: none;[^}]*background: var\(--v8-mesh\);/)
    // Dark: the elevated surface and the hairline-coloured fields keep ink3 readable.
    expect(contrastRatio(token('dark', '--v8-ink3'), token('dark', '--v8-elevated'))).toBeGreaterThanOrEqual(4.5)
    expect(contrastRatio(token('dark', '--color-ink-400'), token('dark', '--color-surface-elevated'))).toBeGreaterThanOrEqual(4.5)
    // Coral never carries white text.
    expect(contrastRatio(V8_WHITE, '#FF6B4A')).toBeLessThan(4.5)
    expect(contrastRatio(V8_INK, '#FF6B4A')).toBeGreaterThanOrEqual(4.5)
  })
})

describe('44px targets and focus rings', () => {
  const rule = (sel: string) => {
    const i = bare.indexOf(`${sel} {`)
    expect(i, sel).toBeGreaterThan(-1)
    return bare.slice(i, bare.indexOf('}', i))
  }
  it('every control is at least 44px', () => {
    expect(rule(':root[data-design-v3] .sp3-header .sp3-cp')).toMatch(/min-height:\s*44px/)
    expect(rule(":root[data-design-v3] .sp3-header [data-testid='header-actions'] > a")).toMatch(/width:\s*44px;[\s\S]*height:\s*44px/)
    expect(rule(':root[data-design-v3] .sp3-tabbar .sp3-tab')).toMatch(/min-height:\s*56px/)
    expect(rule(':root[data-design-v3] .sp3-tabbar .sp3-create')).toMatch(/width:\s*60px;[\s\S]*height:\s*60px/)
    expect(rule(':root[data-design-v3] .v8-glass-btn')).toMatch(/width:\s*max\(44px, var\(--v8-size, 36px\)\);[\s\S]*height:\s*max\(44px/)
    expect(rule(':root[data-design-v3] .v8-pill')).toMatch(/min-height:\s*44px/)
    expect(rule(':root[data-design-v3] .v8-chip')).toMatch(/min-height:\s*44px/)
    expect(rule(':root[data-design-v3] .v8-count')).toMatch(/min-width:\s*44px;[\s\S]*min-height:\s*44px/)
    expect(rule(':root[data-design-v3] .v8-seg > button,\n:root[data-design-v3] .v8-seg > a')).toMatch(/min-height:\s*44px/)
    expect(rule(':root[data-design-v3] .v8-sh-link')).toMatch(/min-height:\s*44px/)
    // The compact pill (38px) is for labels in rows that already have a 44px target (the strip's React).
    expect(rule(":root[data-design-v3] .v8-pill[data-size='compact']")).toMatch(/min-height:\s*38px/)
  })
  it('every control has a visible focus ring in the focus colour', () => {
    for (const sel of [
      ":root[data-design-v3] .sp3-header [data-testid='header-actions'] > a:focus-visible",
      ':root[data-design-v3] .sp3-header .sp3-cp:focus-visible',
      ':root[data-design-v3] .sp3-tabbar .sp3-tab:focus-visible',
      ':root[data-design-v3] .sp3-tabbar .sp3-create:focus-visible',
      ':root[data-design-v3] .v8-pill:focus-visible',
      ':root[data-design-v3] .v8-chip:focus-visible',
      ':root[data-design-v3] .v8-glass-btn:focus-visible',
      ':root[data-design-v3] .v8-capsule:focus-visible',
      ':root[data-design-v3] .v8-count:focus-visible',
      ':root[data-design-v3] .v8-seg > button:focus-visible',
      ':root[data-design-v3] .v8-sh-link:focus-visible',
    ])
      expect(bare, sel).toMatch(new RegExp(`${sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[^{]*\\{[^}]*outline: 2px solid var\\(--v8-focus\\)`))
  })
})

// ---------------------------------------------------------------------------
// The shell, against the real members area.

const ME = { id: '00000000-0000-4000-8000-000000000001', username: 'ada', displayName: 'Ada Okafor' }
const ago = (h: number) => new Date(Date.now() - h * 3600_000).toISOString()
function makeApi(switches: Partial<Features>): AppApi {
  const known: Partial<AppApi> = {
    accessState: async () => ({ status: 'active', expiresAt: null }),
    ownProfile: async () => ({ ...ME, createdAt: ago(48) }) as never,
    me: async () => ({ id: ME.id, username: ME.username, displayName: ME.displayName, complete: true, followingCount: 2, followerCount: 4, cliqueCount: 0, postCount: 1 }),
    myMilestones: async () => ({ welcomeCompletedAt: ago(40), tourCompletedAt: ago(40), tourDismissedAt: null }) as never,
    myDetails: async () => ({ identity: 'both', bio: null, followReason: null, topics: ['food'], onboarded: true }) as never,
    feedbackAccess: async () => ({ available: true, founder: false }),
    moderationAccess: async () => ({ available: true, moderator: false }),
    features: async () => ({ ads: false, sharing: true, videoPosts: false, videoPlayback: false, photos: true, rewards: true, ...switches }) as Features,
    myNotices: async () => [],
    relationships: async () => [],
    unseenCreators: async () => [],
    following: async () => [],
    homeFeed: async () => [],
    homePriority: async () => [],
    avatarLinks: async () => ({}),
    photoLinks: async () => ({}),
  }
  return new Proxy(known, { get: (t, k: string) => (k in t ? t[k as keyof AppApi] : async () => null) }) as AppApi
}
const SESSION = { access_token: 't', refresh_token: 'r', user: { id: ME.id, email: 'ada@example.test' } }
const auth = {
  auth: {
    getSession: async () => ({ data: { session: SESSION }, error: null }),
    onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
  },
} as unknown as SupabaseClient
function renderApp(api: AppApi) {
  for (const k of [`splitpost.tour.${ME.id}`, `splitpost.welcome.${ME.id}`]) window.localStorage.setItem(k, 'seen')
  window.localStorage.setItem(`splitpost.first-steps.${ME.id}`, 'hidden')
  return render(
    <AuthProvider client={auth}>
      <MemoryRouter initialEntries={['/app']}>
        <Routes>
          <Route path="/app/*" element={<MemberRoutes api={api} />} />
        </Routes>
      </MemoryRouter>
    </AuthProvider>,
  )
}

describe('the shell in both skins', () => {
  let meta: HTMLMetaElement
  beforeEach(() => {
    vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined)
    meta = document.createElement('meta')
    meta.name = 'theme-color'
    meta.content = '#faf7f1'
    document.head.appendChild(meta)
  })
  afterEach(() => {
    meta.remove()
    clearLoadCache()
    clearSessionCaches()
    window.localStorage.clear()
    window.sessionStorage.clear()
    resetThemeForTests()
  })

  it.each(['light', 'dark'] as const)('%s: the root carries the gate and the skin; the header and the floating bar are named, in order, with 44px targets', async (skin) => {
    window.localStorage.setItem(THEME_KEY, skin)
    resetThemeForTests()
    renderApp(makeApi({ designV2: true, designV3: true, activityCentre: true, activityCentreAvailable: true }))
    await screen.findByTestId('member-bar')
    const root = document.documentElement
    await waitFor(() => expect(root.getAttribute(DESIGN_V3_ATTRIBUTE)).toBe('on'))
    expect(root.getAttribute(THEME_ATTRIBUTE)).toBe(skin === 'dark' ? 'dark' : null)
    // The browser's bar takes the v8 ground.
    await waitFor(() => expect(meta.content).toBe(V8_GROUND[skin]))
    const header = screen.getByTestId('member-header')
    expect(header.className).toContain('sp3-header')
    expect(within(header).getByRole('link', { name: 'Splitpost home' })).toBeTruthy()
    await waitFor(() => expect(within(within(header).getByTestId('header-actions')).getAllByRole('link').map((a) => a.getAttribute('aria-label'))).toEqual(['Insights', 'Settings', 'Activity']))
    const tabs = screen.getByTestId('member-bar')
    expect(tabs.getAttribute('aria-label')).toBe('Main')
    expect(tabs.className).toContain('sp3-tabbar')
    expect(within(tabs).getAllByRole('link').map((l) => l.textContent?.trim() || l.getAttribute('title'))).toEqual(['Home', 'Discover', 'Create', 'My Split', 'Profile'])
    // The split appears only on + Create.
    expect(within(tabs).getAllByTestId('split-shape')).toHaveLength(1)
    expect(within(within(tabs).getByRole('link', { name: 'Create' })).getByTestId('split-shape')).toBeTruthy()
    // No axe violations in the header and the bar.
    for (const el of [header, tabs]) {
      const r = await axe.run(el, { rules: { 'color-contrast': { enabled: false }, region: { enabled: false } } })
      expect(r.violations.map((v) => v.id)).toEqual([])
    }
  })

  it('design_v3 off: no gate on the root, no v8 class anywhere, the theme colour left alone', async () => {
    window.localStorage.setItem(THEME_KEY, 'dark')
    resetThemeForTests()
    renderApp(makeApi({ designV2: false, designV3: false }))
    await screen.findByTestId('member-bar')
    await act(async () => new Promise((r) => setTimeout(r, 20)))
    const root = document.documentElement
    expect(root.hasAttribute(DESIGN_V3_ATTRIBUTE)).toBe(false)
    expect(root.hasAttribute(THEME_ATTRIBUTE)).toBe(false)
    expect(meta.content).toBe('#faf7f1')
    expect(document.querySelector('[class*="v8-"], .sp3-tabbar, .sp3-header')).toBeNull()
  })
})

// ---------------------------------------------------------------------------
// The primitives ("stories").

const BLOCK = V8_LIGHT_BLOCKS[1]
const photo = <img src="/media/tour/posts/theo-trail.jpg" alt="A ridge at first light" />
function story(skin: 'light' | 'dark', ui: React.ReactNode) {
  document.documentElement.setAttribute(DESIGN_V3_ATTRIBUTE, 'on')
  if (skin === 'dark') document.documentElement.setAttribute(THEME_ATTRIBUTE, 'dark')
  return render(<MemoryRouter>{ui}</MemoryRouter>)
}
async function noViolations(el: Element) {
  const r = await axe.run(el, { rules: { 'color-contrast': { enabled: false }, region: { enabled: false } } })
  expect(r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html).join(' ')}`)).toEqual([])
}

describe.each(['light', 'dark'] as const)('primitives, %s skin', (skin) => {
  it('V8ColourBlock: the block colour on the card, the caption names it, head, media, counts and React in order', async () => {
    const field = skin === 'light' ? BLOCK : V8_DARK_BLOCKS[0]
    const like = vi.fn()
    const { container } = story(
      skin,
      <V8ColourBlock
        field={field}
        layout={skin}
        head={
          <>
            <V8Chip name="Jules Moreau" meta="2h · Music" on={skin === 'light' ? 'block' : 'media'} to="/app/u/jules" label="Jules Moreau, 2 hours ago, Music" avatar={<img src="/a.jpg" alt="" />} />
            <V8GlassButton label="More options" icon={<MoreHorizontal />} on={skin === 'light' ? 'block' : 'media'} />
          </>
        }
        caption="Follow the lowest sound"
        media={photo}
        counts={
          <V8Counts
            items={[
              { icon: <Heart />, value: '855', label: '855 likes, like', onClick: like, pressed: false },
              { icon: <MessageCircle />, value: '44', label: '44 comments' },
            ]}
          />
        }
        react={<V8ReactPill onClick={() => undefined} />}
      />,
    )
    const card = screen.getByRole('article', { name: 'Follow the lowest sound' })
    expect(card.dataset.layout).toBe(skin)
    expect(card.dataset.source).toBe('palette')
    expect(card.style.getPropertyValue('--v8-f')).toBe(field.field)
    expect(card.style.getPropertyValue('--v8-t')).toBe(field.text)
    expect(card.style.getPropertyValue('--v8-pill')).toBe(field.pill)
    expect(screen.getByRole('heading', { level: 3, name: 'Follow the lowest sound' })).toBeTruthy()
    expect(container.querySelector('.v8-block-fade') !== null).toBe(skin === 'dark')
    fireEvent.click(screen.getByRole('button', { name: '855 likes, like' }))
    expect(like).toHaveBeenCalled()
    expect(screen.getByRole('img', { name: '44 comments' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'React' })).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Jules Moreau, 2 hours ago, Music' }).getAttribute('href')).toBe('/app/u/jules')
    await noViolations(container)
  })

  it('V8ColourBlock: a text post (no media) keeps the body in the block', async () => {
    const { container } = story(skin, <V8ColourBlock field={V8_LIGHT_BLOCKS[4]} layout={skin} caption="Three things that went okay" label="Text post by Ada">
      <p>Small wins count.</p>
    </V8ColourBlock>)
    const card = screen.getByRole('article', { name: 'Text post by Ada' })
    expect(card.hasAttribute('data-text')).toBe(true)
    expect(within(card).getByText('Small wins count.')).toBeTruthy()
    expect(container.querySelector('.v8-block-media')).toBeNull()
    await noViolations(container)
  })

  it('V8Chip, V8Pill (every tone), V8ReactPill', async () => {
    const toggle = vi.fn()
    const { container } = story(
      skin,
      <div style={v8FieldStyle(BLOCK)}>
        <V8Chip name="Noor Haddad" meta="Art & design" on="ground" />
        <V8Pill tone="white" onClick={() => undefined}>
          Follow
        </V8Pill>
        <V8Pill tone="primary" onClick={() => undefined}>
          Post
        </V8Pill>
        <V8Pill tone="secondary" to="/app/split">
          My Split
        </V8Pill>
        <V8Pill tone="block">50/50</V8Pill>
        <V8Pill tone="tint" colour="#FF6B4A" pressed={false} onClick={toggle}>
          Travel
        </V8Pill>
        <V8Pill tone="tint" colour="#2447A6" to="/app/discover" current>
          For you
        </V8Pill>
        <V8ReactPill to="/app/react/1" size="compact" />
      </div>,
    )
    const travel = screen.getByRole('button', { name: 'Travel' })
    expect(travel.getAttribute('aria-pressed')).toBe('false')
    expect(travel.style.getPropertyValue('--v8-pc')).toBe('#FF6B4A')
    fireEvent.click(travel)
    expect(toggle).toHaveBeenCalled()
    expect(screen.getByRole('link', { name: 'For you' }).getAttribute('aria-current')).toBe('page')
    expect(screen.getByRole('link', { name: 'React' }).dataset.size).toBe('compact')
    expect(screen.getByText('50/50').closest('.v8-pill')?.tagName).toBe('SPAN')
    expect(screen.getByText('Noor Haddad').closest('.v8-chip')?.getAttribute('data-on')).toBe('ground')
    await noViolations(container)
  })

  it('V8GlassButton: named, a link or a button, with an optional decorative dot and size', async () => {
    const onClick = vi.fn()
    const { container } = story(
      skin,
      <>
        <V8GlassButton label="Settings" icon={<Settings />} to="/app/settings" />
        <V8GlassButton label="Activity, 3 new" icon={<Play />} dot onClick={onClick} size={40} />
      </>,
    )
    expect(screen.getByRole('link', { name: 'Settings' }).getAttribute('href')).toBe('/app/settings')
    const act2 = screen.getByRole('button', { name: 'Activity, 3 new' })
    expect(within(act2).getByTestId('v8-glass-dot').getAttribute('aria-hidden')).toBe('true')
    expect(act2.style.getPropertyValue('--v8-size')).toBe('40px')
    fireEvent.click(act2)
    expect(onClick).toHaveBeenCalled()
    await noViolations(container)
  })

  it('V8Capsule: two faces, the ring colour and badge, one name for the whole capsule', async () => {
    const { container } = story(
      skin,
      <V8Capsule
        ring={skin === 'light' ? '#A8D9CF' : V8_DARK_BLOCKS[2].field}
        ringText={skin === 'light' ? '#101A36' : '#FFFFFF'}
        faces={[<img key="a" src="/a.jpg" alt="" />, <img key="b" src="/b.jpg" alt="" />]}
        badge={
          <>
            <Play aria-hidden="true" />
            0:06
          </>
        }
        name="Benny"
        sub="on Jules's post"
        label="Benny reacted to Jules Moreau, video, 6 seconds"
        to="/app/post/1"
      />,
    )
    const cap = screen.getByRole('link', { name: 'Benny reacted to Jules Moreau, video, 6 seconds' })
    expect(cap.querySelectorAll('.v8-capsule-face')).toHaveLength(2)
    const ring = cap.querySelector<HTMLElement>('.v8-capsule')!
    expect(ring.style.getPropertyValue('--v8-ring')).toBe(skin === 'light' ? '#A8D9CF' : V8_DARK_BLOCKS[2].field)
    expect(cap.querySelector('.v8-capsule-badge')?.textContent).toBe('0:06')
    // The badge text is AA on its ring.
    expect(contrastRatio(skin === 'light' ? '#101A36' : '#FFFFFF', ring.style.getPropertyValue('--v8-ring'))).toBeGreaterThanOrEqual(4.5)
    await noViolations(container)
  })

  it('V8Sheet: a named modal dialog; Escape and the scrim close it, and focus goes back', async () => {
    function Harness() {
      const [open, setOpen] = React.useState(false)
      return (
        <>
          <button type="button" onClick={() => setOpen(true)}>
            Create
          </button>
          <V8Sheet open={open} onClose={() => setOpen(false)} title="Create" sub="Share a photo, a video or words">
            <V8Pill tone="primary" onClick={() => undefined}>
              Photo
            </V8Pill>
          </V8Sheet>
        </>
      )
    }
    const { container } = story(skin, <Harness />)
    const opener = screen.getByRole('button', { name: 'Create' })
    opener.focus()
    fireEvent.click(opener)
    const dialog = screen.getByRole('dialog', { name: 'Create' })
    expect(dialog.getAttribute('aria-modal')).toBe('true')
    expect(document.activeElement).toBe(dialog)
    await noViolations(container)
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(opener)
    fireEvent.click(opener)
    fireEvent.click(screen.getByTestId('v8-scrim'))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('V8Count without an action is read as one figure', () => {
    story(skin, <V8Count icon={<Heart />} value="2.1k" label="2.1 thousand likes" />)
    expect(screen.getByRole('img', { name: '2.1 thousand likes' })).toBeTruthy()
  })
})
