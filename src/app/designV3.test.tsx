// @vitest-environment jsdom
// Premium redesign, PR A (design_v3): tokens and contrast, the split, the tab bar, Today, the Clique card (PR B), the
// reactions rail and its grouping. The whole app with the switch off and on is in app.test.tsx.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import axe from 'axe-core'
import type { AppApi, Post, PostMeta, PostReactionInfo, ReactionOriginal } from './api'
import { AppApiProvider } from './AppApiContext'
import { AuthProvider } from '../auth/AuthProvider'
import { DESIGN_ATTRIBUTE, DESIGN_V3_ATTRIBUTE, V3_GROUND, V8_GROUND, useDesignV2 } from './designV2'
import { SplitRingV3, ringPct, weekSummary } from './designV3Split'
import type { DayEntry } from './splitJourneyModel'
import { ReactionsRail, SplitShape, TabBar, TodayTitle, clockOf, groupReactions, railSubtitle, railTitle, todayEyebrow, useCompactTitle } from './designV3'
import { CliqueCard, cliqueMemberLabel, cliqueSummary } from './designV3Clique'
import type { StripMember } from './ux13Layout'
import { PostItem } from './components'
import { PostMetaProvider } from './content'
import { ToastProvider } from '../components/ui'
import { NavIcons } from './shell'

const css = readFileSync(join(__dirname, 'designV3.css'), 'utf8')
const v2css = readFileSync(join(__dirname, 'designV2.css'), 'utf8')

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  document.documentElement.removeAttribute(DESIGN_V3_ATTRIBUTE)
  document.documentElement.removeAttribute(DESIGN_ATTRIBUTE)
})

/** The value of a token in a block (light: the first :root[data-design-v3] block; dark: the dark one). */
function block(selector: string): string {
  const i = css.indexOf(`${selector} {`)
  if (i < 0) throw new Error(`missing block ${selector}`)
  return css.slice(i, css.indexOf('}', i))
}
const LIGHT = block(':root[data-design-v3]')
const DARK = block(":root[data-design-v3][data-theme='dark']")
function token(b: string, name: string): string {
  // A token is a hex, or another token of the same block (PR B: the ground and the card are single tokens).
  const ref = new RegExp(`${name}:\\s*var\\((--[a-z0-9-]+)\\)\\s*;`, 'i').exec(b)
  if (ref) return token(b, ref[1])
  const m = new RegExp(`${name}:\\s*(#[0-9a-f]{6})`, 'i').exec(b)
  if (!m) throw new Error(`missing token ${name}`)
  return m[1].toLowerCase()
}
function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

describe('design_v3 tokens', () => {
  it('apply only under data-design-v3 (or to design_v3 markup), and design_v2 is untouched', () => {
    const selectors = [...css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{/g)].map((m) => m[1].trim())
    expect(selectors.length).toBeGreaterThan(20)
    for (const s of selectors.filter((x) => !x.startsWith('@media')))
      for (const part of s.split(',').map((x) => x.trim())) expect(part.startsWith(':root[data-design-v3]') || /^(\[[a-z-]+='[a-z]+'\] (> )?)?\.sp3-/.test(part), part).toBe(true)
    // design_v2's own file names no design_v3 rule (its own test keeps every selector under data-design="v2").
    expect(v2css).not.toMatch(/design-v3|sp3-/)
  })

  it('use the logo palette: a pure white ground and navy ink, cobalt, seafoam only as tints; Inter only; no apricot', () => {
    // Founder decision (PR B): pure white, cards a step off it; one ground token behind every screen.
    expect(token(LIGHT, '--sp3-ground')).toBe('#ffffff')
    expect(token(LIGHT, '--sp3-bg')).toBe('#ffffff')
    expect(token(LIGHT, '--sp3-card')).toBe('#f6f6f4')
    expect(token(LIGHT, '--sp3-surface')).toBe('#f6f6f4')
    expect(token(LIGHT, '--sp3-line')).toBe('#ecece9')
    expect(token(LIGHT, '--sp3-ink')).toBe('#101a36')
    expect(token(LIGHT, '--sp3-link')).toBe('#2447a6')
    expect(token(LIGHT, '--sp3-split-top')).toBe('#2447a6')
    expect(token(LIGHT, '--sp3-split-bottom')).toBe('#a8d9cf')
    expect(token(LIGHT, '--sp3-count')).toBe('#a8d9cf')
    expect(token(DARK, '--sp3-bg')).toBe('#0c1631')
    expect(token(DARK, '--sp3-ink')).toBe('#faf7f1')
    expect(token(DARK, '--sp3-ring')).toBe('#8da6ee')
    expect(LIGHT).toMatch(/--font-sans:\s*'Inter Variable'/)
    expect(LIGHT).toMatch(/--font-display:\s*'Inter Variable'/)
    // Apricot (#f6b888) is only in the logo badge: never in these styles.
    expect(css.toLowerCase()).not.toMatch(/f6b888|ff9f6b/)
  })

  it('keep text readable (WCAG AA) in light and dark, and seafoam is only ever behind navy text', () => {
    for (const [b, name] of [
      [LIGHT, 'light'],
      [DARK, 'dark'],
    ] as const) {
      for (const ground of [token(b, '--sp3-bg'), token(b, '--sp3-surface')]) {
        for (const t of ['--sp3-ink', '--sp3-ink2', '--sp3-ink3', '--sp3-link', '--color-text-secondary', '--color-on-header'])
          expect(contrast(token(b, t), ground), `${name}: ${t} on ${ground}`).toBeGreaterThanOrEqual(4.5)
        // The focus ring and the tab bar's icons against the ground: 3:1 (non-text).
        expect(contrast(token(b, '--sp3-ring'), ground), `${name}: ring on ${ground}`).toBeGreaterThanOrEqual(3)
      }
      expect(contrast(token(b, '--sp3-on-tint'), token(b, '--sp3-tint')), `${name}: text on the seafoam tint`).toBeGreaterThanOrEqual(4.5)
    }
    expect(contrast(token(LIGHT, '--sp3-on-count'), token(LIGHT, '--sp3-count')), 'navy on the seafoam count').toBeGreaterThanOrEqual(4.5)
    expect(contrast('#ffffff', '#a8d9cf'), 'white on seafoam must not be used').toBeLessThan(4.5)
    // On media: white captions over the scrim's darkest stop (rgb 10 10 14 at .82 over white is #2b2b2e or darker).
    expect(contrast('#ffffff', '#2b2b2e')).toBeGreaterThanOrEqual(4.5)
    // The + inside the split: navy on white.
    expect(contrast('#101a36', '#ffffff')).toBeGreaterThanOrEqual(4.5)
  })

  it('v8.3 a disabled Share reaction (and every composer primary action) stays readable: solid, ink 2 on the card, 4.5:1 or more in both skins', () => {
    const rule = /\[data-testid='reaction-share'\]:disabled,[\s\S]*?\{([^}]*)\}/.exec(css)?.[1] ?? ''
    expect(rule).toMatch(/background-color: var\(--sp3-card\);/)
    expect(rule).toMatch(/color: var\(--sp3-ink2\);/)
    expect(rule).toMatch(/opacity: 1;/)
    for (const [b, name] of [
      [LIGHT, 'light'],
      [DARK, 'dark'],
    ] as const)
      expect(contrast(token(b, '--sp3-ink2'), token(b, '--sp3-card')), `${name}: disabled label`).toBeGreaterThanOrEqual(4.5)
    // What it replaces: navy on periwinkle at 50% over the dark ground was well under 3:1.
    const mix = (a: string, g: string) => `#${[1, 3, 5].map((i) => Math.round((parseInt(a.slice(i, i + 2), 16) + parseInt(g.slice(i, i + 2), 16)) / 2).toString(16).padStart(2, '0')).join('')}`
    const faded = mix(token(DARK, '--sp3-share'), token(DARK, '--sp3-ground'))
    expect(contrast(mix(token(DARK, '--sp3-on-share'), faded), faded)).toBeLessThan(3)
  })

  it('respect reduced motion and keep 44px targets', () => {
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\)/)
    for (const cls of ['.sp3-cp', '.sp3-link', '.sp3-comments-all']) expect(block(cls), cls).toMatch(/min-height:\s*44px/)
    expect(block('.sp3-acts button,\n.sp3-acts a')).toMatch(/min-height:\s*44px/)
    expect(block('.sp3-tab')).toMatch(/min-height:\s*52px/)
    expect(block('.sp3-create')).toMatch(/width:\s*56px/)
  })
})

describe('useDesignV2 with design_v3', () => {
  it('marks the root while design_v3 is on, and removes it when off or gone', () => {
    const { rerender, unmount } = renderHook(
      ({ on }: { on: boolean }) =>
        useDesignV2({
          ads: true,
          sharing: true,
          videoPosts: false,
          videoPlayback: true,
          photos: false,
          rewards: true,
          designV2: on,
          designV3: on,
        }),
      {
        initialProps: { on: false },
      },
    )
    expect(document.documentElement.hasAttribute(DESIGN_V3_ATTRIBUTE)).toBe(false)
    rerender({ on: true })
    expect(document.documentElement.getAttribute(DESIGN_V3_ATTRIBUTE)).toBe('on')
    expect(document.documentElement.getAttribute(DESIGN_ATTRIBUTE)).toBe('v2')
    rerender({ on: false })
    expect(document.documentElement.hasAttribute(DESIGN_V3_ATTRIBUTE)).toBe(false)
    rerender({ on: true })
    unmount()
    expect(document.documentElement.hasAttribute(DESIGN_V3_ATTRIBUTE)).toBe(false)
  })
})

describe('the split', () => {
  it('is cobalt above and seafoam below on the 14 degree diagonal, decorative', () => {
    const { container } = render(<SplitShape size={52} />)
    const svg = container.querySelector('svg')!
    expect(svg.getAttribute('aria-hidden')).toBe('true')
    const poly = svg.querySelector('polygon')!
    expect(poly.getAttribute('fill')).toContain('--sp3-split-top')
    expect(svg.querySelector('rect:not([rx])')?.getAttribute('fill') ?? svg.querySelectorAll('rect')[1].getAttribute('fill')).toContain('--sp3-split-bottom')
    // Left edge lower than the right: rising left to right, by tan(14) of the width.
    const pts = poly
      .getAttribute('points')!
      .split(' ')
      .map((p) => p.split(',').map(Number))
    const right = pts[2][1]
    const left = pts[3][1]
    expect(left - right).toBeCloseTo(52 * Math.tan((14 * Math.PI) / 180), 1)
  })
})

describe('Today', () => {
  it('says the day as an eyebrow over the page heading', () => {
    expect(todayEyebrow(new Date(Date.UTC(2026, 11, 24, 12)), 'en-GB')).toBe('Thursday 24 December')
    render(<TodayTitle now={new Date(Date.UTC(2026, 11, 24, 12))} />)
    expect(screen.getByRole('heading', { level: 1, name: 'Today' })).toBeTruthy()
    expect(screen.getByTestId('today-eyebrow').textContent).toBe('Thursday 24 December')
  })
})

const NAV = [
  { to: '/app', label: 'Home', icon: NavIcons.home, end: true },
  { to: '/app/discover', label: 'Discover', icon: NavIcons.discover },
  { to: '/app/new', label: 'Create', icon: NavIcons.create },
  { to: '/app/split', label: 'My Split', icon: NavIcons.split },
  { to: '/app/profile', label: 'Profile', icon: NavIcons.profile },
]

describe('the tab bar', () => {
  it('has five destinations in order, Create as the split + named "Create", the current one marked', () => {
    const onCreate = vi.fn()
    render(
      <MemoryRouter initialEntries={['/app']}>
        <TabBar items={NAV} lit={(_i, a) => a} onClick={(to) => (to === '/app/new' ? onCreate : undefined)} />
      </MemoryRouter>,
    )
    const bar = screen.getByRole('navigation', { name: 'Main' })
    const links = within(bar).getAllByRole('link')
    expect(links.map((l) => l.textContent?.trim() || l.getAttribute('title'))).toEqual(['Home', 'Discover', 'Create', 'My Split', 'Profile'])
    const create = within(bar).getByRole('link', { name: 'Create' })
    expect(create.className).toContain('sp3-create')
    expect(within(create).getByTestId('split-shape')).toBeTruthy()
    // Only the + Create carries the split.
    expect(bar.querySelectorAll('[data-testid="split-shape"]')).toHaveLength(1)
    expect(within(bar).getByRole('link', { name: 'Home' }).getAttribute('aria-current')).toBe('page')
    expect(within(bar).getByRole('link', { name: 'Home' }).className).toContain('is-lit')
    fireEvent.click(create)
    expect(onCreate).toHaveBeenCalledTimes(1)
  })
})

const person = (n: number, name = `Person ${n}`) => ({
  id: `u${n}`,
  username: `user${n}`,
  displayName: name,
})

function fakeAuthClient(): SupabaseClient {
  return {
    auth: {
      getSession: async () => ({
        data: { session: { user: { id: 'me' }, access_token: 't' } },
        error: null,
      }),
      onAuthStateChange: () => ({
        data: { subscription: { unsubscribe() {} } },
      }),
    },
  } as unknown as SupabaseClient
}
function wrap(node: React.ReactNode, api: Partial<AppApi> = {}) {
  return render(
    <AuthProvider client={fakeAuthClient()}>
      <MemoryRouter>
        <AppApiProvider
          api={
            {
              avatarUrls: async () => ({}),
              features: async () => ({
                ads: true,
                sharing: true,
                videoPosts: true,
                videoPlayback: true,
                photos: true,
                rewards: true,
              }),
              ...api,
            } as unknown as AppApi
          }
        >
          {node}
        </AppApiProvider>
      </MemoryRouter>
    </AuthProvider>,
  )
}

describe('the Clique card (PR B, the founder concept)', () => {
  const sm = (n: number, name: string, unseenCount: number) => ({ ...person(n, name), avatarUrl: null, latestPostAt: null, unseenCount }) as unknown as StripMember
  const members: StripMember[] = [sm(1, 'Ava Stone', 2), sm(2, 'Leo Park', 0), sm(3, 'Mia Chen', 1), sm(4, 'Noah Reed', 1), sm(5, 'Zoe Hart', 0)]
  const none = new Set<string>()
  it('is one card, open by default: a header saying what is new, a row of circles with first names, Manage Clique last', () => {
    wrap(<CliqueCard members={members} samples={none} />)
    const card = screen.getByTestId('clique-card')
    expect(card.tagName).toBe('SECTION')
    expect(card.getAttribute('aria-label')).toBe('Your Clique')
    const b = screen.getByRole('button', { name: 'Your Clique, 5 creators, 4 new posts' })
    expect(b.getAttribute('aria-expanded')).toBe('true')
    expect(screen.getByTestId('clique-card-summary').textContent).toBe('4 new posts')
    // Never "today": the server's unseen counts are not limited to today.
    expect(card.textContent).not.toMatch(/today/i)
    const tiles = screen.getAllByTestId('clique-portrait')
    expect(tiles.map((t) => t.querySelector('.sp3-clique-name')?.textContent)).toEqual(['Ava', 'Leo', 'Mia', 'Noah', 'Zoe'])
    expect(tiles[0].getAttribute('href')).toBe('/app/catch-up/user1')
    // Each name is said in full, with what is new.
    expect(within(tiles[0]).getByText('Ava Stone has 2 new posts')).toBeTruthy()
    expect(within(tiles[1]).getByText('Leo Park has nothing new')).toBeTruthy()
    // The unread dot only on those with new posts.
    expect(tiles.map((t) => within(t).queryByTestId('unseen-dot') !== null)).toEqual([true, false, true, true, false])
    // Manage Clique is the last tile.
    const items = screen.getByTestId('clique-strip').children
    expect(within(items[items.length - 1] as HTMLElement).getByTestId('clique-manage').textContent).toBe('Manage Clique')
    expect(screen.getByTestId('clique-manage').getAttribute('href')).toBe('/app/clique')
    // The chevron folds it, and opens it again.
    fireEvent.click(b)
    expect(b.getAttribute('aria-expanded')).toBe('false')
    expect(screen.queryByTestId('clique-strip')).toBeNull()
    expect(b.getAttribute('aria-controls')).toBe(screen.getByTestId('clique-card-open').id)
    fireEvent.click(b)
    expect(screen.getByTestId('clique-strip')).toBeTruthy()
  })

  it('says caught up with nothing new, caps the count at 9+, and offers Add to Clique when it is empty', () => {
    expect(cliqueSummary(members.map((m) => ({ ...m, unseenCount: 0 })))).toBe('You’re all caught up')
    expect(cliqueSummary([{ unseenCount: 10 }])).toBe('9+ new posts')
    expect(cliqueSummary([{ unseenCount: 1 }])).toBe('1 new post')
    expect(cliqueMemberLabel(sm(1, 'Ava Stone', 10), none)).toBe('Ava Stone has more than 9 new posts')
    wrap(<CliqueCard members={[]} samples={none} />)
    expect(screen.getByRole('button', { name: 'Your Clique, 0 creators, no one yet' })).toBeTruthy()
    expect(screen.getByTestId('clique-hint')).toBeTruthy()
    expect(screen.getByTestId('clique-manage').textContent).toBe('Add to Clique')
  })

  it('draws the pictures as large circles with a ringed cobalt dot, and every avatar as a circle under design_v3', () => {
    const rule = (sel: string) => {
      const i = css.indexOf(`${sel} {`)
      expect(i, sel).toBeGreaterThan(-1)
      return css.slice(i, css.indexOf('}', i))
    }
    expect(rule('.sp3-clique')).toMatch(/border-radius:\s*28px/)
    expect(rule('.sp3-clique-pic')).toMatch(/width:\s*68px/)
    expect(rule('.sp3-clique-pic')).toMatch(/border-radius:\s*50%/)
    expect(rule('.sp3-clique-dot')).toMatch(/box-shadow:\s*0 0 0 2\.5px var\(--sp3-surface\)/)
    expect(css).toMatch(/:root\[data-design-v3\] \[data-avatar\] \{\s*border-radius:\s*9999px !important;/)
  })
})

// ---------------------------------------------------------------------------
// The reactions rail.

const at = (m: number) => new Date(Date.UTC(2026, 11, 24, 12, m)).toISOString()
const original = (id: string, author = person(9, 'Leo Park'), kind: 'photo' | 'video' | null = 'photo'): ReactionOriginal => ({
  id,
  author,
  body: 'The bay',
  createdAt: at(0),
  media:
    kind === 'photo'
      ? { kind: 'photo', width: 1200, height: 900, description: null }
      : kind === 'video'
        ? {
            kind: 'video',
            width: 720,
            height: 1280,
            description: null,
            durationMs: 30000,
            poster: true,
          }
        : null,
})
const post = (id: string, author: ReturnType<typeof person>, over: Partial<Post> = {}): Post => ({
  id,
  author,
  body: `Reaction ${id}`,
  createdAt: at(Number(id.replace(/\D/g, '')) || 1),
  likeCount: 0,
  commentCount: 0,
  likedByMe: false,
  authorInMyClique: true,
  isMine: false,
  media: {
    kind: 'video',
    width: 720,
    height: 1280,
    description: null,
    durationMs: 24000,
    poster: true,
  },
  ...over,
})
const take = (o: ReactionOriginal | null, state: 'available' | 'removed' | 'unavailable' = 'available'): PostReactionInfo => ({
  takes: 0,
  takeAllowed: false,
  reaction: { state, originalCreator: o?.author ?? null, original: o },
})

describe('grouping reactions (pure)', () => {
  const leo = original('o1')
  it('one reaction stays a card; two or more people reacting to one original make one group at the first of them', () => {
    const one = [post('r1', person(1))]
    expect(groupReactions(one, new Map([['r1', take(leo)]]), 'me').at.size).toBe(0)
    const posts = [post('a', person(5)), post('r1', person(1)), post('b', person(6)), post('r2', person(2)), post('r3', person(3))]
    const info = new Map<string, PostReactionInfo | null>([
      ['a', null],
      ['r1', take(leo)],
      ['b', { takes: 2, takeAllowed: true, reaction: null }],
      ['r2', take(leo)],
      ['r3', take(leo)],
    ])
    const g = groupReactions(posts, info, 'me')
    expect([...g.at.keys()]).toEqual(['r1'])
    expect(g.at.get('r1')!.posts.map((p) => p.id)).toEqual(['r1', 'r2', 'r3'])
    expect(g.at.get('r1')!.people).toBe(3)
    expect([...g.grouped]).toEqual(['r1', 'r2', 'r3'])
  })

  it('keeps mixed originals apart: each original with two or more people gets its own group, a lone one stays a card', () => {
    const mia = original('o2', person(8, 'Mia Chen'), 'video')
    const posts = [post('r1', person(1)), post('r2', person(2)), post('r3', person(3)), post('r4', person(4)), post('r5', person(5))]
    const info = new Map([
      ['r1', take(leo)],
      ['r2', take(mia)],
      ['r3', take(leo)],
      ['r4', take(mia)],
      ['r5', take(original('o3'))],
    ])
    const g = groupReactions(posts, info, 'me')
    expect([...g.at.entries()].map(([k, v]) => [k, v.original.id, v.posts.map((p) => p.id)])).toEqual([
      ['r1', 'o1', ['r1', 'r3']],
      ['r2', 'o2', ['r2', 'r4']],
    ])
    expect(g.grouped.has('r5')).toBe(false)
  })

  it('never the member’s own reactions, suggestions, removed or unavailable originals, or one person twice', () => {
    const posts = [
      post('r1', person(1)),
      post('m1', { id: 'me', username: 'mia', displayName: 'Mia' }, { isMine: true }),
      post('s1', person(2), {
        suggestion: {
          reason: 'popular',
          label: 'Popular',
          topic: null,
          divider: null,
        },
      }),
      post('x1', person(3)),
      post('r2', person(1)),
    ]
    const info = new Map([
      ['r1', take(leo)],
      ['m1', take(leo)],
      ['s1', take(leo)],
      ['x1', take(leo, 'removed')],
      ['r2', take(leo)],
    ])
    expect(groupReactions(posts, info, 'me').at.size).toBe(0)
  })

  it('names reactions to the member’s own post as "your", and says Clique only when everyone is in it', () => {
    const mine = original('o9', { id: 'me', username: 'mia', displayName: 'Mia' }, 'video')
    const posts = [post('r1', person(1)), post('r2', person(2), { authorInMyClique: false })]
    const g = groupReactions(
      posts,
      new Map([
        ['r1', take(mine)],
        ['r2', take(mine)],
      ]),
      'me',
    ).at.get('r1')!
    expect(g.own).toBe(true)
    expect(railTitle(g)).toBe('Reactions to your video')
    expect(railSubtitle(g)).toBe('2 people you follow')
    expect(railTitle({ original: leo, own: false })).toBe('Reactions to Leo’s photo')
    expect(railSubtitle({ people: 4, allClique: true })).toBe('4 people from your Clique')
    expect(clockOf(24000)).toBe('0:24')
    expect(clockOf(75500)).toBe('1:16')
  })
})

describe('the reactions rail', () => {
  it('shows the original, a heading, View (to the reactions view) and one portrait tile per reaction, named and reachable', async () => {
    const leo = original('o1')
    const posts = [post('r1', person(1, 'Ava Stone')), post('r2', person(2, 'Noah Reed'), { media: null }), post('r3', person(3, 'Mia Chen'))]
    const group = groupReactions(posts, new Map(posts.map((p) => [p.id, take(leo)])), 'me').at.get('r1')!
    wrap(<ReactionsRail group={group} />, {
      videoLinks: async () => ({}),
      photoLinks: async () => ({}),
    } as Partial<AppApi>)
    const rail = screen.getByRole('region', {
      name: 'Reactions to Leo’s photo',
    })
    expect(
      within(rail).getByRole('heading', {
        level: 2,
        name: 'Reactions to Leo’s photo',
      }),
    ).toBeTruthy()
    expect(within(rail).getByText('3 people from your Clique')).toBeTruthy()
    expect(within(rail).getByRole('link', { name: 'Open Leo Park’s original photo' }).getAttribute('href')).toBe('/app/post/o1')
    const view = within(rail).getByRole('link', {
      name: 'View reactions to Leo’s photo',
    })
    expect(view.getAttribute('href')).toBe('/app/post/o1/takes')
    expect(view.className).toContain('sp3-link')
    const tiles = within(rail).getAllByTestId('reactions-rail-tile')
    expect(tiles.map((t) => t.getAttribute('aria-label'))).toEqual(['Ava Stone’s reaction, 0:24', 'Noah Reed’s reaction', 'Mia Chen’s reaction, 0:24'])
    expect(tiles.map((t) => t.getAttribute('href'))).toEqual(['/app/post/r1', '/app/post/r2', '/app/post/r3'])
    // Focus order: the original, View, then the tiles in the feed's order.
    const order = [...rail.querySelectorAll('a')].map((a) => a.getAttribute('data-testid'))
    expect(order).toEqual(['reactions-rail-original', 'reactions-rail-view', 'reactions-rail-tile', 'reactions-rail-tile', 'reactions-rail-tile'])
    // No accessibility violations a DOM check can find (names, roles, lists).
    const result = await axe.run(rail, {
      rules: { 'color-contrast': { enabled: false } },
    })
    expect(result.violations.map((v) => v.id)).toEqual([])
  })
})

// ---------------------------------------------------------------------------
// Polish (founder review of PR A, Dec 24): the compact header, Today's weight, My Split's glyph, Share, the reaction
// header.

describe('the compact header', () => {
  it('is a solid surface (ivory, dark: navy) with the hairline once compact, never see-through', () => {
    const header = block('.sp3-header')
    expect(header).toMatch(/background:\s*var\(--sp3-bg\);/)
    expect(header).not.toMatch(/color-mix|transparent\)|rgb\(|backdrop-filter/)
    expect(block('.sp3-header.is-compact')).toMatch(/border-bottom-color:\s*var\(--sp3-line\)/)
    // The ground behind it is a solid colour in both themes.
    expect(token(LIGHT, '--sp3-bg')).toBe('#ffffff')
    expect(token(DARK, '--sp3-bg')).toBe('#0c1631')
    // The old translucent header is gone.
    expect(css).not.toMatch(/\[data-testid='member-header'\]\[data-design='v3'\] \{/)
  })

  it('shows one title at a time: the wordmark, or once compact the badge and "Today"', () => {
    expect(block('.sp3-compact-title')).toMatch(/display:\s*none/)
    expect(block('.sp3-header.is-compact .sp3-compact-title')).toMatch(/display:\s*block/)
    expect(block(":root[data-design-v3] .sp3-header.is-compact [data-testid='member-brand'] .sp3-wordmark")).toMatch(/display:\s*none/)
  })

  it('turns compact once the large Today has scrolled under the header, and back', async () => {
    const callbacks: IntersectionObserverCallback[] = []
    class IO {
      constructor(cb: IntersectionObserverCallback) {
        callbacks.push(cb)
      }
      observe() {}
      disconnect() {}
    }
    vi.stubGlobal('IntersectionObserver', IO)
    function Probe() {
      return <span data-testid="probe">{useCompactTitle() ? 'compact' : 'large'}</span>
    }
    render(
      <>
        <TodayTitle />
        <Probe />
      </>,
    )
    expect(screen.getByTestId('probe').textContent).toBe('large')
    const fire = (isIntersecting: boolean, top: number) =>
      act(() => callbacks[0]([{ isIntersecting, boundingClientRect: { top } } as IntersectionObserverEntry], {} as IntersectionObserver))
    fire(false, -40)
    expect(screen.getByTestId('probe').textContent).toBe('compact')
    fire(true, 10)
    expect(screen.getByTestId('probe').textContent).toBe('large')
    vi.unstubAllGlobals()
  })
})

describe('Today', () => {
  it('is the concept’s large title: Inter 700 at 34/41 with -0.025em tracking, also over design_v2’s heading weight', () => {
    expect(block('.sp3-title')).toMatch(/font:\s*700 34px\/41px/)
    expect(block('.sp3-title')).toMatch(/letter-spacing:\s*-0\.025em/)
    const over = block(":root[data-design-v3][data-design='v2'] main h1.sp3-title")
    expect(over).toMatch(/font-weight:\s*700/)
    expect(over).toMatch(/letter-spacing:\s*-0\.025em/)
    render(<TodayTitle />)
    expect(screen.getByRole('heading', { level: 1, name: 'Today' }).className).toContain('sp3-title')
  })
})

describe('My Split in the tab bar', () => {
  it('keeps the shell’s own icon under design_v3 (the founder kept it, Dec 24, 2026)', () => {
    render(
      <MemoryRouter initialEntries={['/app']}>
        <TabBar items={NAV} lit={(_i, a) => a} onClick={() => undefined} />
      </MemoryRouter>,
    )
    const split = within(screen.getByRole('navigation', { name: 'Main' })).getByRole('link', { name: 'My Split' })
    expect(split.querySelector('[data-testid="tab-split-ring"]')).toBeNull()
    // The rounded square split on the diagonal, the same glyph as with the switch off.
    expect(split.querySelector('rect')).toBeTruthy()
    const { container } = render(<NavIcons.split />)
    expect(split.querySelector('svg')!.innerHTML).toBe(container.querySelector('svg')!.innerHTML)
  })
})

describe('Share in the composer', () => {
  it('is solid cobalt (dark: the lifted cobalt with navy type), readable (AA) in both themes', () => {
    expect(token(LIGHT, '--sp3-share')).toBe('#2447a6')
    expect(token(LIGHT, '--sp3-on-share')).toBe('#faf7f1')
    expect(token(DARK, '--sp3-share')).toBe('#8da6ee')
    expect(token(DARK, '--sp3-on-share')).toBe('#0c1631')
    for (const b of [LIGHT, DARK]) {
      expect(contrast(token(b, '--sp3-on-share'), token(b, '--sp3-share'))).toBeGreaterThanOrEqual(4.5)
      expect(contrast(token(b, '--sp3-on-share'), token(b, '--sp3-share-hover'))).toBeGreaterThanOrEqual(4.5)
      // The button stands out from the page (3:1, non-text).
      expect(contrast(token(b, '--sp3-share'), token(b, '--sp3-bg'))).toBeGreaterThanOrEqual(3)
    }
    // Navy type on plain cobalt (the dark theme before this) would not be readable.
    expect(contrast('#0c1631', '#2447a6')).toBeLessThan(4.5)
  })

  it('applies to every primary publish action in the composer', () => {
    const i = css.indexOf(":root[data-design-v3] [data-composer-section='publish'] > button[type='submit'],")
    expect(i).toBeGreaterThan(0)
    const rule = css.slice(i, css.indexOf('}', i))
    for (const id of ['composer-publish', 'composer-publish-keyboard', 'reaction-share', 'reaction-share-keep', 'seq-publish']) expect(rule, id).toContain(`[data-testid='${id}']`)
    expect(rule).toMatch(/background-color:\s*var\(--sp3-share\);/)
    expect(rule).toMatch(/color:\s*var\(--sp3-on-share\);/)
  })
})

describe('a single reaction’s header', () => {
  const RO = '11111111-1111-4111-8111-111111111111'
  const RT = '22222222-2222-4222-8222-222222222222'
  const lena = { id: 'g1', username: 'lena', displayName: 'Lena Fischer-Montgomery' }
  const priya = { id: 'r1', username: 'priya', displayName: 'Priya Ramanathan-Krishnan' }
  const photo = { kind: 'photo', width: 1600, height: 1200, description: 'A loaf' } as NonNullable<Post['media']>
  const original: ReactionOriginal = { id: RO, author: lena, body: 'Sunrise ride', createdAt: '2026-12-11T10:00:00Z', media: photo }
  function show(v3: boolean) {
    const api = new Proxy(
      {
        features: async () => ({ ads: true, sharing: true, videoPosts: false, videoPlayback: true, photos: true, rewards: true, reactions: true, reactionsAvailable: true, reactionIdentity: true, livePoints: true, designV2: v3, designV3: v3 }),
        postReactions: async (ids: string[]) => Object.fromEntries(ids.map((id) => [id, { takes: 0, takeAllowed: false, reaction: id === RT ? { state: 'available', originalCreator: lena, original } : null }])),
        postMeta: async (ids: string[]) => Object.fromEntries(ids.map((id) => [id, { repostedByMe: false, repostCount: 0, savedByMe: false } as unknown as PostMeta])),
        takeSegments: async () => ({}),
        takeClipLinks: async () => ({}),
      } as unknown as Partial<AppApi>,
      { get: (t, k: string) => (k in t ? t[k as keyof AppApi] : async () => null) },
    ) as AppApi
    const post: Post = { id: RT, author: priya, body: 'My take on it', createdAt: '2026-12-12T10:00:00Z', likeCount: 3, commentCount: 1, likedByMe: false, authorInMyClique: true, isMine: false, media: photo }
    return render(
      <MemoryRouter initialEntries={['/app']}>
        <AppApiProvider api={api}>
          <ToastProvider>
            <PostMetaProvider>
              <PostItem post={post} />
            </PostMetaProvider>
          </ToastProvider>
        </AppApiProvider>
      </MemoryRouter>,
    )
  }

  it('on: one avatar, one line "Priya reacted to Lena’s photo" cut short with an ellipsis, the full sentence as its name, the time, 50/50 and the menu', async () => {
    show(true)
    const header = await waitFor(() => {
      const h = screen.getByTestId('reaction-attribution-header')
      expect(h.dataset.style).toBe('v3')
      return h
    })
    expect(header.className).toContain('sp3-rxh')
    expect(header.getAttribute('role')).toBe('group')
    expect(header.getAttribute('aria-label')).toBe('Priya Ramanathan-Krishnan reacted to Lena Fischer-Montgomery’s photo')
    expect(header.getAttribute('title')).toBe(header.getAttribute('aria-label'))
    expect(screen.getByRole('group', { name: 'Priya Ramanathan-Krishnan reacted to Lena Fischer-Montgomery’s photo' })).toBe(header)
    // One avatar: the reactor's, linking to their profile.
    const avatars = within(header).getAllByTestId('member-avatar-link')
    expect(avatars).toHaveLength(1)
    expect(avatars[0].getAttribute('href')).toBe('/app/u/priya')
    expect(within(header).queryByTestId('reaction-avatars')).toBeNull()
    // One compact line, first names shown, full names read, each linking to its profile.
    const line = within(header).getByTestId('reaction-identity')
    expect(line.className).toBe('sp3-rxh-line')
    expect(line.textContent).toBe('Priyareacted toLena’s photo')
    expect(within(line).getByRole('link', { name: 'Priya Ramanathan-Krishnan' }).getAttribute('href')).toBe('/app/u/priya')
    expect(within(line).getByRole('link', { name: 'Lena Fischer-Montgomery' }).getAttribute('href')).toBe('/app/u/lena')
    for (const n of within(line).getAllByTestId('reaction-name')) expect(n.className).toContain('sp3-rxh-name')
    // The line never wraps and the names give way with an ellipsis; "reacted to" and "’s photo" never shrink.
    expect(block('.sp3-rxh-line')).toMatch(/white-space:\s*nowrap/)
    expect(block('.sp3-rxh-line')).toMatch(/display:\s*flex/)
    expect(block('.sp3-rxh-name')).toMatch(/text-overflow:\s*ellipsis/)
    expect(block('.sp3-rxh-name')).toMatch(/overflow:\s*hidden/)
    expect(block('.sp3-rxh-name')).toMatch(/min-width:\s*0/)
    expect(block('.sp3-rxh-to')).toMatch(/flex:\s*none/)
    expect(block('.sp3-rxh-noun')).toMatch(/flex:\s*none/)
    // No large reaction symbol; the quiet 50/50 label with the time; the menu kept.
    expect(within(header).queryByTestId('reaction-symbol')).toBeNull()
    const chip = await within(header).findByTestId('reaction-split-badge')
    expect(chip.textContent).toContain('50/50')
    expect(within(header).getByTestId('reaction-byline-row').contains(chip)).toBe(true)
    expect(within(header).getByTestId('reaction-identity').contains(chip)).toBe(false)
    expect(within(header).getByRole('button', { name: /more|options|menu/i })).toBeTruthy()
    // The reaction stays reaction-led: its media, then the caption.
    expect(screen.getByTestId('reaction-immersive').dataset.layout).toBe('photo-pair')
    expect(screen.getByTestId('post-caption').textContent).toBe('My take on it')
    const result = await axe.run(header, { rules: { 'color-contrast': { enabled: false } } })
    expect(result.violations.map((v) => v.id)).toEqual([])
  })

  it('off: the Floating header as before (two avatars, the full names, the reaction symbol)', async () => {
    show(false)
    const header = await waitFor(() => {
      const h = screen.getByTestId('reaction-attribution-header')
      expect(h.dataset.style).toBe('floating')
      return h
    })
    expect(header.getAttribute('role')).toBeNull()
    expect(within(header).getAllByTestId('member-avatar-link')).toHaveLength(2)
    expect(within(header).getByTestId('reaction-identity').textContent).toBe('Priya Ramanathan-Krishnanreacted toLena Fischer-Montgomery')
    expect(within(header).getByTestId('reaction-symbol')).toBeTruthy()
  })
})

// ---------------------------------------------------------------------------
// PR B: the ground, the browser bar, My Split's week, and the new screens' targets and contrast.

describe('PR B: one ground, pure white', () => {
  it('every screen, the header and the tab bar take the one ground token; cards, hairlines and sunken fields a step off it', () => {
    for (const t of ['--color-paper', '--color-surface-page', '--color-surface-header', '--sp3-bg']) expect(LIGHT, t).toMatch(new RegExp(`${t}:\\s*var\\(--sp3-ground\\);`))
    for (const t of ['--color-paper', '--color-surface-page', '--color-surface-header', '--sp3-bg']) expect(DARK, t).toMatch(new RegExp(`${t}:\\s*var\\(--sp3-ground\\);`))
    expect(token(DARK, '--sp3-ground')).toBe('#0c1631')
    expect(token(LIGHT, '--sp3-sunken')).toBe('#eeeeeb')
    expect(LIGHT).toMatch(/--sp3-glass:\s*color-mix\(in srgb, var\(--sp3-card\)/)
    // Signature screens (Discover, Saved, profiles) sit on the ground too: no white slab.
    expect(css).toMatch(/:root\[data-design-v3\] \.sig \{[^}]*--sig-surface:\s*var\(--sp3-ground\);/)
  })

  it('muted text stays AA on white, on the card and in the sunken search field, light and dark', () => {
    for (const b of [LIGHT, DARK])
      for (const ground of ['--sp3-ground', '--sp3-card', '--sp3-sunken'])
        for (const t of ['--sp3-ink', '--sp3-ink2', '--sp3-ink3']) expect(contrast(token(b, t), token(b, ground)), `${t} on ${ground}`).toBeGreaterThanOrEqual(4.5)
  })

  it('the browser bar takes the ground while design_v3 is on, and is put back when it is off', () => {
    const meta = document.createElement('meta')
    meta.name = 'theme-color'
    meta.content = '#faf7f1'
    document.head.appendChild(meta)
    try {
      const h = renderHook(({ v3 }) => useDesignV2({ designV2: true, designV3: v3 } as never), { initialProps: { v3: true } })
      // v8 (design_v3 on is the v8 design): the bar takes the v8 ground, since v8.1 the tinted porcelain (designV8.test.tsx).
      expect(meta.content).toBe(V8_GROUND.light)
      expect(V3_GROUND.light).toBe(token(LIGHT, '--sp3-ground'))
      expect(V3_GROUND.dark).toBe(token(DARK, '--sp3-ground'))
      h.rerender({ v3: false })
      expect(meta.content).toBe('#faf7f1')
      h.unmount()
    } finally {
      meta.remove()
    }
  })

  it('the new controls are 44px targets with a visible focus ring, and their motion stops with reduced motion', () => {
    const block = (sel: string) => {
      const i = css.indexOf(`${sel} {`)
      expect(i, sel).toBeGreaterThan(-1)
      return css.slice(i, css.indexOf('}', i))
    }
    expect(block('.sp3-pill')).toMatch(/min-height:\s*44px/)
    expect(block('.sp3-see-all')).toMatch(/min-height:\s*44px/)
    expect(block('.sp3-help-row,\n.sp3-help-item')).toMatch(/min-height:\s*52px/)
    expect(block('.sp3-clique-head')).toMatch(/min-height:\s*52px/)
    expect(css).toMatch(/\[data-testid='profile-tabs'\] > \[role='tab'\] \{[^}]*min-height:\s*44px/)
    expect(css).toMatch(/\[data-testid='discover-tabs'\] > button \{[^}]*min-height:\s*44px/)
    for (const sel of ['.sp3-pill:focus-visible', '.sp3-help-row:focus-visible', '.sp3-quote-text:focus-visible']) expect(css, sel).toContain(sel)
    const reduced = css.slice(css.indexOf('@media (prefers-reduced-motion: reduce)'))
    expect(reduced).toMatch(/\.sp3-chevron/)
  })
})

describe('the header and Profile (founder, Dec 24)', () => {
  const media = (q: string) => {
    const i = css.indexOf(`@media (${q}) {`)
    expect(i, q).toBeGreaterThan(-1)
    let depth = 0
    for (let j = css.indexOf('{', i); j < css.length; j++) {
      if (css[j] === '{') depth++
      else if (css[j] === '}' && --depth === 0) return css.slice(i, j)
    }
    return ''
  }
  it('fits at 320px: below 375px the badge stands alone, below 360px the points show the number only', () => {
    expect(media('max-width: 374.98px')).toMatch(/\.sp3-header \[data-testid='member-brand'\] \.sp3-wordmark \{\s*display:\s*none/)
    expect(media('max-width: 359.98px')).toMatch(/\.sp3-header \.sp3-cp small \{\s*display:\s*none/)
    expect(media('max-width: 399.98px')).toMatch(/\.sp3-header \.sp3-cp \{\s*padding:\s*0 4px/)
    // At 320: 12px inset, the 30px badge, then at most the points (number only) and three 44px icons, 8px inset.
    expect(12 + 30 + 8 + 70 + 3 * 44 + 8).toBeLessThanOrEqual(320)
    // The compact header's title still has room (Today, 17px).
    expect(block('.sp3-compact-title')).toMatch(/font:\s*600 17px/)
  })
  it('the Support button and the three tabs in the new look: full labels, no icons, no truncation', () => {
    expect(block(':root[data-design-v3] .sp3-support-btn')).toMatch(/background:\s*var\(--sp3-card\)/)
    expect(css).toContain(':root[data-design-v3] .sp3-support-btn:focus-visible')
    expect(block(":root[data-design-v3] [data-testid='profile-tabs'] > [role='tab'] > svg")).toMatch(/display:\s*none/)
    const label = block(":root[data-design-v3] [data-testid='profile-tabs'] > [role='tab'] > span")
    expect(label).toMatch(/text-overflow:\s*clip/)
    expect(label).toMatch(/overflow:\s*visible/)
    expect(css).not.toMatch(/\.sp3-support \{|\.sp3-support-note/)
  })
})

describe('PR B: My Split', () => {
  const e = (daysAgo: number, points: number, state: DayEntry['state'] = 'confirmed', creatorId: string | null = 'c1'): DayEntry => ({
    at: new Date(Date.UTC(2026, 11, 24, 12) - daysAgo * 86400000).toISOString(),
    points,
    creatorId,
    creatorUsername: null,
    postId: null,
    state,
  })
  const now = new Date(Date.UTC(2026, 11, 24, 13))
  it('this week is the last seven days of the member’s own points: confirmed and pending apart, active days and creators', () => {
    expect(weekSummary([e(0, 10), e(1, 5, 'confirmed', 'c2'), e(1, 3), e(2, 4, 'pending'), e(3, 7, 'excluded'), e(9, 50)], now)).toEqual({ confirmed: 18, pending: 4, days: 2, creators: 2 })
    expect(weekSummary([], now)).toEqual({ confirmed: 0, pending: 0, days: 0, creators: 0 })
    expect(weekSummary(undefined, now)).toBeNull()
  })
  it('the ring follows the goal only, empty without one; it never shows a tick', () => {
    expect(ringPct(null)).toBe(0)
    expect(ringPct({ kind: 'none' } as never)).toBe(0)
    expect(ringPct({ kind: 'level', pct: 140 } as never)).toBe(100)
    expect(ringPct({ kind: 'qualify', pct: 37 } as never)).toBe(37)
    render(<SplitRingV3 balance={1240} goal={{ kind: 'qualify', pct: 100, qualified: true } as never} entries={[]} paused={false} />)
    const hero = screen.getByTestId('v3-split-hero')
    expect(hero.querySelector('.lucide-check')).toBeNull()
    expect(screen.getByTestId('v3-split-balance').textContent).toBe('1,240')
    expect(within(hero).getByText('Simulated')).toBeTruthy()
    expect(hero.textContent).not.toMatch(/\$|cash|guarantee|payout/i)
    // Cobalt on its track: the ring draws in the link colour (cobalt), never apricot.
    expect(css).toMatch(/\.sp3-split-ring \{[^}]*color:\s*var\(--sp3-link\)/)
  })
})

describe('PR B follow-up: My Split below the ring and the creators mosaic (design_v3 only)', () => {
  it('the lower My Split sections take the redesign tokens: cards on the card colour with a hairline, 20px corners, no mint and no cobalt slab', () => {
    const rule = (sel: string) => {
      const i = css.indexOf(`${sel} {`)
      expect(i, sel).toBeGreaterThan(-1)
      return css.slice(i, css.indexOf('}', i))
    }
    expect(rule(':root[data-design-v3] .sp3-split-page')).toMatch(/display: contents/)
    expect(rule(':root[data-design-v3] .sp3-split-page .bg-sp-secondary-tint:not(.rounded-full)')).toMatch(/background: var\(--sp3-card\)[\s\S]*border: 1px solid var\(--sp3-line\)[\s\S]*border-radius: 20px/)
    expect(rule(":root[data-design-v3] .sp3-split-page [data-testid='split-earn-card']")).toMatch(/background: var\(--sp3-card\)/)
    expect(css).toMatch(/\.sp3-split-page \[data-testid='split-earn-card'\] \[data-testid='split-earn-action'\] \{\s*color: var\(--sp3-link\)/)
  })

  it('the founder’s Discover concept: the seafoam pill, the 28px hero with its scrim, 140×128 creator tiles at 24px, the two-column 20px grid', () => {
    const section = css.slice(css.indexOf('Discover concept (founder, Dec 24'))
    expect(section.length).toBeGreaterThan(100)
    expect(section).toMatch(/\.sp3-discover-head h1\.sp3-title \{[^}]*font: 700 34px/)
    expect(section).toMatch(/input\[type='search'\] \{[^}]*border-radius: 16px;[^}]*background: var\(--sp3-sunken\)/)
    expect(section).toMatch(/\.sp3-pill\[data-on='true'\] \{[^}]*background: var\(--sp3-tint\);[^}]*color: var\(--sp3-on-tint\);[^}]*box-shadow: inset 0 0 0 1\.5px var\(--sp3-count\)/)
    expect(section).toMatch(/\.sp3-disc-hero \{[^}]*border-radius: 28px/)
    expect(section).toMatch(/\.sp3-disc-hero\[data-image='post'\] \.sp3-disc-hero-link::after \{[^}]*linear-gradient/)
    expect(section).toMatch(/\.sp3-disc-creator \{[^}]*width: 140px/)
    expect(section).toMatch(/\.sp3-disc-creator-pic \{[^}]*height: 128px;[^}]*border-radius: 24px/)
    expect(section).toMatch(/\.sp3-disc-grid \{[^}]*grid-template-columns: repeat\(2, minmax\(0, 1fr\)\)/)
    expect(section).toMatch(/\.sp3-disc-grid \[data-testid='mosaic-tile'\] \{[^}]*border-radius: 20px/)
    // 44px targets and a visible focus ring on every new control.
    for (const sel of ['.sp3-disc-follow {', ":root[data-design-v3] .sp3-disc-creator > button,", '.sp3-disc-suggest-name {']) expect(section.slice(section.indexOf(sel), section.indexOf('}', section.indexOf(sel))), sel).toMatch(/min-height: 44px/)
    for (const sel of ['.sp3-disc-hero-link:focus-visible', '.sp3-disc-follow:focus-visible', '.sp3-disc-creator-link:focus-visible']) expect(section, sel).toContain(sel)
    // The PR B mosaic cards are gone.
    expect(css).not.toMatch(/sp3-creator-mosaic|sp3-picked/)
  })
})
