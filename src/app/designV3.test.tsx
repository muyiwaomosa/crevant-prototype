// @vitest-environment jsdom
// Premium redesign, PR A (design_v3): tokens and contrast, the split, the tab bar, Today, the Clique capsule, the
// reactions rail and its grouping. The whole app with the switch off and on is in app.test.tsx.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, renderHook, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import axe from 'axe-core'
import type { AppApi, Post, PostReactionInfo, ReactionOriginal } from './api'
import { AppApiProvider } from './AppApiContext'
import { AuthProvider } from '../auth/AuthProvider'
import { DESIGN_ATTRIBUTE, DESIGN_V3_ATTRIBUTE, useDesignV2 } from './designV2'
import { CliqueCapsule, ReactionsRail, SplitShape, TabBar, TodayTitle, clockOf, groupReactions, railSubtitle, railTitle, todayEyebrow, type CapsuleMember } from './designV3'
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

  it('use the logo palette: ivory and navy ink, cobalt, seafoam only as tints; Inter only; no apricot', () => {
    expect(token(LIGHT, '--sp3-bg')).toBe('#faf7f1')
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

describe('the Clique capsule', () => {
  const members: CapsuleMember[] = [
    { ...person(1, 'Ava Stone'), unseenCount: 2 },
    { ...person(2, 'Leo Park'), unseenCount: 0 },
    { ...person(3, 'Mia Chen'), unseenCount: 1 },
    { ...person(4, 'Noah Reed'), unseenCount: 1 },
    { ...person(5, 'Zoe Hart'), unseenCount: 0 },
  ]
  it('folds the Clique into one button saying what is new, and opens the existing strip', () => {
    wrap(<CliqueCapsule members={members} strip={<section data-testid="clique-row">strip</section>} />)
    const b = screen.getByRole('button', {
      name: 'Your Clique, 5 creators, 4 new posts',
    })
    expect(b.getAttribute('aria-expanded')).toBe('false')
    expect(screen.getByTestId('clique-capsule-count').textContent).toBe('4')
    expect(screen.getByText('4 new posts')).toBeTruthy()
    // Four faces at most, those with something new first.
    expect(screen.getByTestId('clique-capsule-faces').children).toHaveLength(4)
    expect(screen.queryByTestId('clique-row')).toBeNull()
    fireEvent.click(b)
    expect(b.getAttribute('aria-expanded')).toBe('true')
    expect(b.getAttribute('aria-controls')).toBe('sp3-clique-open')
    expect(within(screen.getByTestId('clique-capsule-open')).getByTestId('clique-row')).toBeTruthy()
  })

  it('says caught up with nothing new, caps the count at 9+, and links to the Clique when it is empty', () => {
    wrap(<CliqueCapsule members={members.map((m) => ({ ...m, unseenCount: 0 }))} strip={null} />)
    expect(
      screen.getByRole('button', {
        name: 'Your Clique, 5 creators, all caught up',
      }),
    ).toBeTruthy()
    expect(screen.queryByTestId('clique-capsule-count')).toBeNull()
    cleanup()
    wrap(<CliqueCapsule members={[{ ...person(1), unseenCount: 10 }]} strip={null} />)
    expect(screen.getByTestId('clique-capsule-count').textContent).toBe('9+')
    expect(
      screen.getByRole('button', {
        name: 'Your Clique, 1 creator, more than 9 new posts',
      }),
    ).toBeTruthy()
    cleanup()
    wrap(<CliqueCapsule members={[]} strip={null} />)
    expect(screen.getByRole('link', { name: /Your Clique/ }).getAttribute('href')).toBe('/app/clique')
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
