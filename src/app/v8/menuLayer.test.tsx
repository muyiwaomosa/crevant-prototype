// @vitest-environment jsdom
// v8.3 menu fix (founder, Dec 26, Android Chrome, light skin): on a Home picture card and on the post page, the "···"
// menu opened as a white pill with no readable "Report" (half-drawn on Home, blank on the post page). Two causes, both
// in the v8 stylesheets: on Home the card's head (holding the menu) and its body (the caption) shared z-index 2, so the
// later caption painted over the open menu and took its taps; on the post page and the reaction card a descendant
// `.v8o-who button` rule turned every button in the head white, the menu's items included. These tests guard both,
// that a closed menu leaves nothing behind, and that no v8 closed state relies on opacity alone.
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { OverflowMenu } from '../components'

afterEach(cleanup)

const APP = join(__dirname, '..')
const strip = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, '')
const read = (path: string) => strip(readFileSync(path, 'utf8'))
/** Every stylesheet the redesign (design_v3) adds: designV3.css, designV8.css and src/app/v8/*.css. */
const V8_SHEETS: Record<string, string> = Object.fromEntries([
  ...['designV3.css', 'designV8.css'].map((f) => [f, read(join(APP, f))]),
  ...readdirSync(__dirname)
    .filter((f) => f.endsWith('.css'))
    .map((f) => [`v8/${f}`, read(join(__dirname, f))]),
])

/** Top-level and @media rules as [selector, body], @keyframes left out (their frames are not resting states). */
function rules(css: string): Array<[string, string]> {
  const out: Array<[string, string]> = []
  let i = 0
  const walk = (end: number, inKeyframes: boolean) => {
    while (i < end) {
      const open = css.indexOf('{', i)
      if (open < 0 || open >= end) return
      const head = css.slice(i, open).trim()
      // Find the matching close brace.
      let depth = 1
      let j = open + 1
      while (j < css.length && depth > 0) {
        if (css[j] === '{') depth++
        else if (css[j] === '}') depth--
        j++
      }
      const body = css.slice(open + 1, j - 1)
      if (head.startsWith('@')) {
        const keyframes = /^@(-webkit-)?keyframes/.test(head)
        const save = i
        i = open + 1
        walk(j - 1, inKeyframes || keyframes)
        i = save
      } else if (!inKeyframes) out.push([head.replace(/\s+/g, ' '), body])
      i = j
    }
  }
  walk(css.length, false)
  return out
}
const zIndexOf = (css: string, selector: string): number | null => {
  let z: number | null = null
  for (const [sel, body] of rules(css)) {
    if (!sel.split(',').some((s) => s.trim() === selector)) continue
    const m = body.match(/(?:^|;|\s)z-index:\s*(-?\d+)/)
    if (m) z = Number(m[1])
  }
  return z
}

describe('OverflowMenu (the "···" menu on every post card and post page)', () => {
  function renderMenu() {
    render(
      <div>
        <p>Elsewhere on the page</p>
        <OverflowMenu label="More options for this post by Priya">
          <button type="button">Report</button>
        </OverflowMenu>
      </div>,
    )
    return screen.getByRole('button', { name: 'More options for this post by Priya' })
  }

  it('is not rendered while closed: nothing in the accessibility tree, no panel, nothing to tap', () => {
    const more = renderMenu()
    expect(more.getAttribute('aria-expanded')).toBe('false')
    expect(screen.queryByTestId('overflow-menu')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Report' })).toBeNull()
    expect(screen.queryByRole('menu')).toBeNull()
    expect(screen.queryByText('Report')).toBeNull()
  })

  it('opens with its items, and closing it (the button again, Escape, a tap outside) leaves nothing behind', () => {
    const more = renderMenu()
    for (const close of [
      () => fireEvent.click(more),
      () => fireEvent.keyDown(document, { key: 'Escape' }),
      () => fireEvent.mouseDown(screen.getByText('Elsewhere on the page')),
    ]) {
      fireEvent.click(more)
      expect(more.getAttribute('aria-expanded')).toBe('true')
      expect(screen.getByTestId('overflow-menu').contains(screen.getByRole('button', { name: 'Report' }))).toBe(true)
      close()
      expect(more.getAttribute('aria-expanded')).toBe('false')
      expect(screen.queryByTestId('overflow-menu')).toBeNull()
      expect(screen.queryByText('Report')).toBeNull()
    }
  })
})

describe('the open menu is drawn over the caption (Home picture card)', () => {
  it("the picture card's head, which holds the menu, sits above its body, which holds the caption link", () => {
    const home = V8_SHEETS['v8/home.css']
    const base = V8_SHEETS['designV8.css']
    const head = zIndexOf(home, ":root[data-design-v3] .v8-block.v8h-card[data-layout='dark'] .v8-block-head")
    const body =
      zIndexOf(home, ":root[data-design-v3] .v8-block.v8h-card[data-layout='dark'] .v8-block-body") ??
      zIndexOf(base, ":root[data-design-v3] .v8-block[data-layout='dark'] .v8-block-body")
    expect(head).not.toBeNull()
    expect(body).not.toBeNull()
    expect(head!).toBeGreaterThan(body!)
  })

  it('every v8 card head above its body (the text card and the base colour block too)', () => {
    const home = V8_SHEETS['v8/home.css']
    const base = V8_SHEETS['designV8.css']
    expect(zIndexOf(home, ':root[data-design-v3] .v8h-card .v8-block-head')!).toBeGreaterThan(zIndexOf(base, ":root[data-design-v3] .v8-block[data-layout='dark'] .v8-block-body")!)
    expect(zIndexOf(base, ":root[data-design-v3] .v8-block[data-layout='dark'] .v8-block-head")!).toBeGreaterThan(zIndexOf(base, ":root[data-design-v3] .v8-block[data-layout='dark'] .v8-block-body")!)
  })
})

describe("a host's styles never reach the items of a menu opened inside it", () => {
  // The places a post's "···" menu is drawn in the redesign: the Home card's head (.v8h-more, .v8-block-head) and the
  // post page's and reaction card's author line (.v8o-who). A rule there may style the More button itself (a direct
  // child: `> div > button`), never every button below it.
  const HOSTS = ['.v8o-who', '.v8h-more', '.v8-block-head']
  it('no descendant button or link rule under a menu host', () => {
    const offenders: string[] = []
    for (const [file, css] of Object.entries(V8_SHEETS))
      for (const [sel] of rules(css))
        for (const one of sel.split(','))
          for (const host of HOSTS) {
            const m = one.match(new RegExp(`${host.replace('.', '\\.')}(?![\\w-])(.*)$`))
            if (!m) continue
            const rest = m[1]
            // A direct child (the avatar link) or the More button itself (`> div > button`) is fine; `host button`,
            // `host div button`, `host > div > div button` reach the open menu's items.
            const ownChild = /^(\[[^\]]*\]|:[\w-]+)*\s*>\s*(div\s*>\s*)?(button|a)\b/.test(rest)
            if (!ownChild && /(^|\s|>)\s*(button|a)\b/.test(rest)) offenders.push(`${file}: ${one.trim()}`)
          }
    expect(offenders).toEqual([])
  })
})

describe('closed states never rely on opacity alone (no transition has to finish on a phone)', () => {
  // Resting rules that make something transparent must also take it out (visibility: hidden or display: none),
  // except these, each for a reason.
  const ALLOWED: Record<string, string> = {
    // The unfolded Clique once it has scrolled entirely under the header: still the page's own row (its height keeps
    // the feed in place, and a focused tile must not lose focus); the header covers it.
    ":root[data-design-v3] .v8h-cq[data-folded='true']": 'scrolled under the header',
    // The faces inside the folded capsule (.v8h-cap), which carries visibility: hidden for them while unfolded.
    ':root[data-design-v3] .v8h-cap-face': 'inside .v8h-cap',
  }
  it('every opacity: 0 resting rule also hides (or is listed with its reason)', () => {
    const offenders: string[] = []
    for (const [file, css] of Object.entries(V8_SHEETS))
      for (const [sel, body] of rules(css)) {
        if (!/(?:^|;|\s)opacity:\s*0(?:\.0*)?\s*(;|$)/.test(body)) continue
        if (/visibility:\s*hidden|display:\s*none/.test(body)) continue
        if (sel.split(',').every((s) => s.trim() in ALLOWED)) continue
        offenders.push(`${file}: ${sel}`)
      }
    expect(offenders).toEqual([])
  })

  it('the folded Clique capsule and its band are hidden until folded, and shown when folded', () => {
    const home = V8_SHEETS['v8/home.css']
    const body = (selector: string) =>
      rules(home)
        .filter(([sel]) => sel === selector)
        .map(([, b]) => b)
        .join(';')
    expect(body(':root[data-design-v3] .v8h-cap')).toMatch(/visibility:\s*hidden/)
    expect(body(':root[data-design-v3] .v8h-cap-band')).toMatch(/visibility:\s*hidden/)
    expect(body(":root[data-design-v3] .v8h-cap-layer[data-folded='true'] .v8h-cap")).toMatch(/visibility:\s*visible/)
    expect(body(":root[data-design-v3] .v8h-cap-layer[data-folded='true'] .v8h-cap-band")).toMatch(/visibility:\s*visible/)
  })
})
