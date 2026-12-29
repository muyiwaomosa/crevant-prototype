import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const ROOT = join(__dirname, '..', '..', '..')
const css = readFileSync(join(ROOT, 'src', 'index.css'), 'utf8')
const html = readFileSync(join(ROOT, 'index.html'), 'utf8')

function token(name: string): string {
  const m = new RegExp(`--color-${name}:\\s*(#[0-9a-f]{6})`, 'i').exec(css)
  if (!m) throw new Error(`missing token --color-${name}`)
  return m[1]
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

describe('Splitpost design tokens (Modern Disruptor)', () => {
  it('defines the chosen palette exactly, with the accessible variants from contrast testing', () => {
    expect(token('sp-primary').toLowerCase()).toBe('#2447a6')
    expect(token('sp-accent').toLowerCase()).toBe('#f6b888')
    expect(token('sp-secondary').toLowerCase()).toBe('#a8d9cf')
    expect(token('sp-bg').toLowerCase()).toBe('#faf7f1')
    expect(token('sp-ink').toLowerCase()).toBe('#1b2430')
    expect(token('sp-accent-text').toLowerCase()).toBe('#94481a')
    for (const n of ['sp-primary-raised', 'sp-secondary-tint', 'sp-secondary-on-dark', 'sp-link', 'sp-muted', 'sp-muted-on-dark']) token(n)
    expect(css).toMatch(/--font-sp-display:\s*'Archivo Variable', 'Archivo'/)
    expect(css).toMatch(/--font-sp-body:\s*'Inter Variable', 'Inter'/)
  })

  it('tunes the shared tokens to the same palette, so the tour, /join and account screens match', () => {
    expect(token('brand-600')).toBe(token('sp-primary'))
    expect(token('brand-500')).toBe(token('sp-primary-raised'))
    expect(token('spark-400')).toBe(token('sp-accent'))
    expect(token('spark-600')).toBe(token('sp-accent-text'))
    expect(token('paper')).toBe(token('sp-bg'))
    expect(css).toMatch(/--font-sans: 'Inter Variable', 'Inter'/)
    expect(css).toMatch(/--font-display: 'Archivo Variable', 'Archivo'/)
  })

  it('maps the retired ink scale onto the approved roles, so the app has one token set (SP-UX-001 6.1)', () => {
    expect(token('ink-900')).toBe(token('sp-ink'))
    expect(token('ink-500')).toBe(token('sp-muted'))
    expect(token('card-edge')).toBe(token('ink-100'))
    expect(token('hairline').toLowerCase()).toBe('#e8e3d8')
    // Every ink step used for text still reads on white and ivory.
    for (const step of ['ink-400', 'ink-500', 'ink-600', 'ink-700', 'ink-800', 'ink-900'])
      for (const bg of ['#ffffff', token('paper')]) expect(contrast(token(step), bg), `${step} on ${bg}`).toBeGreaterThanOrEqual(4.5)
  })

  it('adds status colours that pass 4.5:1 on ivory, white and their own tints, and the type scale', () => {
    expect(token('success').toLowerCase()).toBe('#24704f')
    expect(token('warning').toLowerCase()).toBe('#8a5a00')
    expect(token('danger').toLowerCase()).toBe('#b3261e')
    for (const s of ['success', 'warning', 'danger'])
      for (const bg of ['#ffffff', token('sp-bg'), token(`${s}-tint`)]) expect(contrast(token(s), bg), `${s} on ${bg}`).toBeGreaterThanOrEqual(4.5)
    const scale = [...css.matchAll(/--text-([a-z-]+):\s*([\d.]+)rem;/g)].map((m) => [m[1], Number(m[2]) * 16])
    expect(Object.fromEntries(scale)).toEqual({ micro: 11, wordmark: 19, caption: 12, meta: 13, body: 15, subhead: 17, title: 20, 'title-lg': 26, display: 34, hero: 40 })
  })

  it('retires the earlier palettes everywhere: no orange, midnight, teal, green or gold', () => {
    expect(css).not.toMatch(/#ff6a2b|#b83c14|#10142e|#1b2152|#163d3a|#38a88a|#d6a14a|#f5f1e8|sp-(orange|midnight|teal|green|gold|cream)\b/i)
    const sources = [readFileSync(join(ROOT, 'public', 'favicon.svg'), 'utf8'), readFileSync(join(ROOT, 'src', 'components', 'Wordmark.tsx'), 'utf8')]
    for (const src of sources) expect(src).not.toMatch(/#ff6a2b|#10142e|#163d3a|#38a88a/i)
    expect(html).toMatch(/<meta name="theme-color" content="#faf7f1" \/>/)
  })

  it('keeps the shared-token pairs the tour relies on readable', () => {
    const pairs: Array<[string, string, string]> = [
      ['primary button: white on brand-600', '#ffffff', token('brand-600')],
      ['links: brand-700 on white', token('brand-700'), '#ffffff'],
      ['badges: brand-700 on brand-50', token('brand-700'), token('brand-50')],
      ['notes: spark-700 on spark-50', token('spark-700'), token('spark-50')],
      ['spark button: ink-900 on spark-400', token('ink-900'), token('spark-400')],
      ['spark text on white', token('spark-600'), '#ffffff'],
      ['body text on paper', token('ink-600'), token('paper')],
    ]
    for (const [what, fg, bg] of pairs) expect(contrast(fg, bg), `${what}: ${contrast(fg, bg).toFixed(2)}`).toBeGreaterThanOrEqual(4.5)
  })

  it('meets WCAG 2.2 AA for the pairs the design uses', () => {
    const pairs: Array<[string, string, string, number]> = [
      ['buttons and fills: ink on seafoam', 'sp-ink', 'sp-secondary', 4.5],
      ['body text: ink on ivory', 'sp-ink', 'sp-bg', 4.5],
      ['text on cobalt: ivory on cobalt', 'sp-bg', 'sp-primary', 4.5],
      ['links and eyebrows on ivory', 'sp-link', 'sp-bg', 4.5],
      ['small seafoam text on cobalt', 'sp-secondary-on-dark', 'sp-primary', 4.5],
      ['apricot text on ivory', 'sp-accent-text', 'sp-bg', 4.5],
      ['apricot on cobalt (headline highlight, small labels)', 'sp-accent', 'sp-primary', 4.5],
      ['ink on apricot (avatar initials)', 'sp-ink', 'sp-accent', 4.5],
      ['muted text on ivory', 'sp-muted', 'sp-bg', 4.5],
      ['muted text on cobalt', 'sp-muted-on-dark', 'sp-primary', 4.5],
      ['muted text on raised cobalt', 'sp-muted-on-dark', 'sp-primary-raised', 4.5],
      ['ink on the seafoam tint', 'sp-ink', 'sp-secondary-tint', 4.5],
      ['links on the seafoam tint', 'sp-link', 'sp-secondary-tint', 4.5],
      ['the Clique chip: seafoam text on the seafoam tint', 'sp-secondary-text', 'sp-secondary-tint', 4.5],
      ['the active navigation capsule: cobalt on brand-50', 'sp-primary', 'brand-50', 4.5],
    ]
    for (const [what, fg, bg, min] of pairs) {
      expect(contrast(token(fg), token(bg)), `${what}: ${contrast(token(fg), token(bg)).toFixed(2)}`).toBeGreaterThanOrEqual(min)
    }
    // The unrefined apricot would fail for small text on cobalt; that's why it was lifted.
    expect(contrast('#f2a66b', token('sp-primary'))).toBeLessThan(4.5)
    // Apricot and seafoam can't carry text on ivory, which is why the darker text variants exist.
    expect(contrast(token('sp-accent'), token('sp-bg'))).toBeLessThan(3)
  })

  it('meets WCAG 2.2 AA for every text pair on the homepage (Dec 29 rebuild)', () => {
    const W = '#ffffff'
    const t = (n: string) => (n.startsWith('#') ? n : token(n))
    const pairs: Array<[string, string, string]> = [
      ['headings and body: ink on white', 'lp-ink', W],
      ['secondary text on white', 'lp-ink-2', W],
      ['secondary text on the cobalt tint (hero)', 'lp-ink-2', 'lp-tint-cobalt'],
      ['secondary text on the saffron tint (Who)', 'lp-ink-2', 'lp-tint-saffron'],
      ['secondary text on the sea tint (invitation)', 'lp-ink-2', 'lp-tint-sea'],
      ['ink on the saffron tint', 'lp-ink', 'lp-tint-saffron'],
      ['cobalt emphasis and links on white', 'sp-primary', W],
      ['cobalt emphasis on the cobalt tint', 'sp-primary', 'lp-tint-cobalt'],
      ['the light eyebrow: cobalt on the cobalt tint', 'sp-primary', 'lp-tint-cobalt'],
      ['white on cobalt buttons', W, 'sp-primary'],
      ['beat numbers: coral text on white', 'lp-coral-text', W],
      ['coral text on the coral tint', 'lp-coral-text', 'lp-tint-coral'],
      ['violet tag', 'lp-violet-text', 'lp-tint-violet'],
      ['sea tag', 'lp-sea-text', 'lp-tint-sea'],
      ['Where: white on ink', W, 'lp-ink'],
      ['Where: soft text on ink', 'lp-on-navy', 'lp-ink'],
      ['Where: soft text on the navy cards', 'lp-on-navy', 'lp-navy'],
      ['Where: saffron 50:50 on ink', 'lp-saffron', 'lp-ink'],
      ['the dark eyebrow: saffron on deep navy', 'lp-saffron', '#24305a'],
    ]
    for (const [what, fg, bg] of pairs) expect(contrast(t(fg), t(bg)), `${what}: ${contrast(t(fg), t(bg)).toFixed(2)}`).toBeGreaterThanOrEqual(4.5)
    // Plain coral is decorative only (arrows, bars): it cannot carry text on white, which is why coral text exists.
    expect(contrast(token('lp-coral'), W)).toBeLessThan(4.5)
  })

  it('serves its typefaces itself: no Google Fonts link, and the font tokens name the self-hosted families', () => {
    expect(html).not.toMatch(/fonts\.googleapis\.com|fonts\.gstatic\.com/)
    for (const t of ['font-sans', 'font-sp-body']) expect(css).toMatch(new RegExp(`--${t}: 'Inter Variable'`))
    for (const t of ['font-display', 'font-sp-display']) expect(css).toMatch(new RegExp(`--${t}: 'Archivo Variable'`))
  })
})
