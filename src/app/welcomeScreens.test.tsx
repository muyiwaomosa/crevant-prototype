// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { WelcomeGate, WelcomeScreens, welcomeProgress } from './welcomeScreens'

/**
 * The four welcome screens (founder-approved onboarding correction): the
 * locked wording and illustrations, the ways to move between screens, and
 * "once, resumable" on this device.
 */

const ID = 'member-1'
const KEY = `splitpost.welcome-screens.${ID}`

afterEach(() => {
  cleanup()
  window.localStorage.clear()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const region = () => screen.getByTestId('welcome-screens')
const current = () => within(region()).getByRole('group')
const next = () => fireEvent.click(within(region()).getByRole('button', { name: 'Next' }))
const back = () => fireEvent.click(within(region()).getByRole('button', { name: 'Back' }))
/** The visible text of the current screen, one entry per element that holds words. */
const words = () => [...current().querySelectorAll('p, h1, dt, dd, button')].map((e) => e.textContent)

describe('the wording, verbatim', () => {
  it('screens 1 to 4 say exactly the approved words, in this order', () => {
    render(<WelcomeScreens memberId={ID} onDone={() => {}} />)
    expect(words()).toEqual([
      'WELCOME TO SPLITPOST',
      'You deserve a split.',
      'You create. You watch. You connect. You support.',
      "You help make social media successful. Why shouldn't you get a split of that success?",
      'Welcome to Splitpost.',
    ])
    next()
    expect(words()).toEqual([
      'BUILT DIFFERENTLY',
      'Built on connections. Not algorithms.',
      "Creators shouldn't have to hope their followers see their posts.",
      "And you shouldn't have to scroll endlessly to find the people and content you care about.",
      'Real connections. Real value.',
    ])
    next()
    expect(words()).toEqual([
      'GROW TOGETHER',
      'We grow together. We split together.',
      'Creators deserve to earn a living doing what they love.',
      'Fans deserve a split for helping them succeed.',
      'When we create value together, we split that value together.',
    ])
    next()
    expect(words()).toEqual([
      "THAT'S SPLITPOST",
      "Don't just post. Get your split.",
      'Post.',
      'The content that brings us together.',
      'Split.',
      'The value we earn together.',
      'Discover what matters. Stay connected. Get rewarded.',
      'During early access, rewards are simulated and have no cash value.',
      "Let's get started",
    ])
  })

  it('hierarchy and colours: seafoam eyebrow, ivory headline, seafoam closing; Post. in seafoam and Split. in apricot; an ivory CTA with cobalt text', () => {
    render(<WelcomeScreens memberId={ID} onDone={() => {}} />)
    expect(region().className).toContain('bg-sp-primary')
    const s = current()
    expect(within(s).getByText('WELCOME TO SPLITPOST').className).toMatch(/text-sp-secondary.*uppercase|uppercase.*text-sp-secondary/)
    expect(within(s).getByRole('heading', { level: 1 }).className).toMatch(/font-sp-display/)
    expect(within(s).getByRole('heading', { level: 1 }).className).toMatch(/text-sp-bg/)
    expect(within(s).getByText('Welcome to Splitpost.').className).toContain('text-sp-secondary')
    // The illustration sits between the eyebrow and the headline.
    const order = [...s.querySelectorAll('[data-testid="welcome-illustration-1"], h1, p')].map((e) => e.tagName.toLowerCase())
    expect(order.slice(0, 3)).toEqual(['p', 'svg', 'h1'])
    for (let i = 0; i < 3; i++) next()
    expect(within(current()).getByText('Post.').className).toContain('text-sp-secondary')
    expect(within(current()).getByText('Split.').className).toContain('text-sp-accent')
    const cta = within(current()).getByRole('button', { name: "Let's get started" })
    expect(cta.className).toContain('bg-sp-bg')
    expect(cta.className).toContain('text-sp-primary')
    // No figures or percentages added.
    for (const n of [1, 2, 3, 4]) expect(screen.getByTestId(`welcome-screen-${n}`).textContent).not.toMatch(/\d|%|\$/)
  })
})

describe('the illustrations, locked geometry', () => {
  const shape = (el: Element) => [el.tagName.toLowerCase(), Object.fromEntries([...el.attributes].map((a) => [a.name, a.value]))]
  const svg = (n: number) => document.querySelector(`[data-testid="welcome-illustration-${n}"]`)!
  const geometry = (n: number) => [...svg(n).children].map(shape)

  it('each SVG is exactly the approved drawing (viewBox and every element)', () => {
    render(<WelcomeScreens memberId={ID} onDone={() => {}} />)
    for (const n of [1, 2, 3, 4]) {
      expect(svg(n).getAttribute('viewBox')).toBe('0 0 240 125')
      expect(svg(n).getAttribute('aria-hidden')).toBe('true')
    }
    expect(geometry(1)).toEqual([
      ['rect', { x: '86', y: '20', width: '68', height: '82', rx: '15', fill: 'none', stroke: '#FAF7F1', 'stroke-width': '2' }],
      ['path', { d: 'M95 34 L145 34 L145 52 L95 65Z', fill: '#FAF7F1' }],
      ['path', { d: 'M95 74 L145 61 L145 88 L95 88Z', fill: '#A8D9CF' }],
      ['path', { d: 'M78 75 L162 53', stroke: '#F6B888', 'stroke-width': '4', 'stroke-linecap': 'round' }],
    ])
    expect(geometry(2)).toEqual([
      ['circle', { cx: '45', cy: '62', r: '25', fill: '#A8D9CF' }],
      ['circle', { cx: '45', cy: '55', r: '8', fill: '#2447A6' }],
      ['path', { d: 'M31 76 Q45 56 59 76', fill: '#2447A6' }],
      ['circle', { cx: '195', cy: '62', r: '25', fill: '#A8D9CF' }],
      ['circle', { cx: '195', cy: '55', r: '8', fill: '#2447A6' }],
      ['path', { d: 'M181 76 Q195 56 209 76', fill: '#2447A6' }],
      ['path', { d: 'M72 62 H168', stroke: '#FAF7F1', 'stroke-width': '2', 'stroke-dasharray': '5 5' }],
      ['circle', { cx: '120', cy: '62', r: '29', fill: '#FAF7F1' }],
      ['path', { d: 'M120 78 C85 56 110 38 120 54 C130 38 155 56 120 78', fill: '#2447A6' }],
    ])
    expect(geometry(3)).toEqual([
      ['path', { d: 'M35 107 H205', stroke: '#7188C5', 'stroke-width': '1' }],
      ['rect', { x: '53', y: '82', width: '23', height: '25', rx: '5', fill: '#A8D9CF' }],
      ['rect', { x: '90', y: '64', width: '23', height: '43', rx: '5', fill: '#A8D9CF' }],
      ['rect', { x: '127', y: '45', width: '23', height: '62', rx: '5', fill: '#A8D9CF' }],
      ['rect', { x: '164', y: '26', width: '23', height: '81', rx: '5', fill: '#F6B888' }],
      ['path', { d: 'M48 69 L90 52 L125 44 L181 26', stroke: '#FAF7F1', 'stroke-width': '3', fill: 'none', 'stroke-linecap': 'round' }],
    ])
    expect(geometry(4)).toEqual([
      ['circle', { cx: '120', cy: '62', r: '45', fill: '#FAF7F1' }],
      ['path', { d: 'M120 17 A45 45 0 0 1 146.45 98.4 L120 62Z', fill: '#F6B888' }],
      ['path', { d: 'M146.45 98.4 A45 45 0 0 1 77.2 75.9 L120 62Z', fill: '#A8D9CF' }],
      ['circle', { cx: '120', cy: '62', r: '21', fill: '#2447A6' }],
    ])
  })
})

describe('moving between screens', () => {
  const live = () => screen.getByTestId('welcome-announcement').textContent
  const dots = () => within(screen.getByTestId('welcome-dots')).getAllByRole('listitem')
  const activeDot = () => dots().findIndex((d) => d.getAttribute('aria-current') === 'step')

  it('a labelled region; each screen is announced; Next and Back are focusable buttons; four dots mark where the member is', () => {
    render(<WelcomeScreens memberId={ID} onDone={() => {}} />)
    expect(region().getAttribute('aria-roledescription')).toBe('carousel')
    expect(region().getAttribute('aria-label')).toBe('Welcome to Splitpost')
    expect(document.activeElement).toBe(region())
    expect(current().getAttribute('aria-label')).toBe('Screen 1 of 4')
    expect(live()).toBe('Screen 1 of 4')
    expect(dots()).toHaveLength(4)
    expect(activeDot()).toBe(0)
    expect(dots()[0].className).toContain('bg-sp-bg')
    expect(dots()[1].className).toContain('bg-sp-pagination')
    // Nothing to go back to on the first screen; only the current screen is in the accessibility tree.
    expect(within(region()).queryByRole('button', { name: 'Back' })).toBeNull()
    expect(within(region()).getAllByRole('group')).toHaveLength(1)
    next()
    expect(current().getAttribute('aria-label')).toBe('Screen 2 of 4')
    expect(live()).toBe('Screen 2 of 4')
    expect(activeDot()).toBe(1)
    back()
    expect(live()).toBe('Screen 1 of 4')
    expect(activeDot()).toBe(0)
  })

  it('the arrow keys move forward and back, and stop at either end', () => {
    render(<WelcomeScreens memberId={ID} onDone={() => {}} />)
    fireEvent.keyDown(region(), { key: 'ArrowLeft' })
    expect(live()).toBe('Screen 1 of 4')
    for (let i = 0; i < 5; i++) fireEvent.keyDown(region(), { key: 'ArrowRight' })
    expect(live()).toBe('Screen 4 of 4')
    // No Next on the last screen: "Let's get started" is the way on.
    expect(within(region()).queryByRole('button', { name: 'Next' })).toBeNull()
    fireEvent.keyDown(region(), { key: 'ArrowLeft' })
    expect(live()).toBe('Screen 3 of 4')
  })

  it('keyboard focus is never lost: from Next on screen 3 it moves to "Let\'s get started"; from Back on screen 2 to the region', () => {
    render(<WelcomeScreens memberId={ID} onDone={() => {}} />)
    for (let i = 0; i < 3; i++) {
      const b = within(region()).getByRole('button', { name: 'Next' })
      b.focus()
      fireEvent.click(b)
    }
    expect(document.activeElement).toBe(within(region()).getByRole('button', { name: "Let's get started" }))
    for (let i = 0; i < 3; i++) {
      const b = within(region()).getByRole('button', { name: 'Back' })
      b.focus()
      fireEvent.click(b)
    }
    expect(document.activeElement).toBe(region())
  })

  it('a horizontal swipe moves a screen; a short or mostly vertical move does not', () => {
    // jsdom has no PointerEvent: a mouse event with the pointer fields stands in.
    if (!('PointerEvent' in window)) {
      class PointerEventStub extends MouseEvent {
        pointerId: number
        pointerType: string
        constructor(type: string, init: PointerEventInit = {}) {
          super(type, init)
          this.pointerId = init.pointerId ?? 0
          this.pointerType = init.pointerType ?? 'mouse'
        }
      }
      vi.stubGlobal('PointerEvent', PointerEventStub)
    }
    render(<WelcomeScreens memberId={ID} onDone={() => {}} />)
    const track = screen.getByTestId('welcome-track').parentElement!
    const swipe = (dx: number, dy = 0) => {
      fireEvent.pointerDown(track, { pointerId: 1, clientX: 200, clientY: 300, button: 0, pointerType: 'touch' })
      fireEvent.pointerMove(track, { pointerId: 1, clientX: 200 + dx, clientY: 300 + dy, pointerType: 'touch' })
      fireEvent.pointerUp(track, { pointerId: 1, clientX: 200 + dx, clientY: 300 + dy, pointerType: 'touch' })
    }
    swipe(-120)
    expect(live()).toBe('Screen 2 of 4')
    swipe(-20)
    expect(live()).toBe('Screen 2 of 4')
    swipe(-60, 200)
    expect(live()).toBe('Screen 2 of 4')
    swipe(120)
    expect(live()).toBe('Screen 1 of 4')
  })

  it('with reduced motion the screens change without sliding', () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('reduce'), media: q }) as MediaQueryList)
    render(<WelcomeScreens memberId={ID} onDone={() => {}} />)
    expect(screen.getByTestId('welcome-track').className).not.toContain('transition-transform')
    next()
    expect(screen.getByTestId('welcome-track').style.transform).toContain('-100%')
  })
})

describe('once, and resumable', () => {
  it("\"Let's get started\" finishes the welcome; it is never shown again for this member", () => {
    const view = render(
      <WelcomeGate memberId={ID}>
        <p>Name step</p>
      </WelcomeGate>,
    )
    for (let i = 0; i < 3; i++) next()
    fireEvent.click(within(region()).getByRole('button', { name: "Let's get started" }))
    expect(screen.getByText('Name step')).toBeTruthy()
    expect(screen.queryByTestId('welcome-screens')).toBeNull()
    expect(window.localStorage.getItem(KEY)).toBe('done')
    view.unmount()
    render(
      <WelcomeGate memberId={ID}>
        <p>Name step</p>
      </WelcomeGate>,
    )
    expect(screen.getByText('Name step')).toBeTruthy()
    expect(screen.queryByTestId('welcome-screens')).toBeNull()
  })

  it('interrupted, the member resumes on the screen they reached; another member starts at the beginning', () => {
    const view = render(<WelcomeScreens memberId={ID} onDone={() => {}} />)
    next()
    next()
    expect(welcomeProgress(ID)).toBe(2)
    view.unmount()
    const again = render(<WelcomeScreens memberId={ID} onDone={() => {}} />)
    expect(screen.getByTestId('welcome-announcement').textContent).toBe('Screen 3 of 4')
    back()
    expect(welcomeProgress(ID)).toBe(1)
    again.unmount()
    render(<WelcomeScreens memberId="member-2" onDone={() => {}} />)
    expect(screen.getByTestId('welcome-announcement').textContent).toBe('Screen 1 of 4')
  })

  it('an unreadable or unknown stored value starts at the first screen', () => {
    window.localStorage.setItem(KEY, 'seen')
    expect(welcomeProgress(ID)).toBe(0)
    window.localStorage.setItem(KEY, '7')
    expect(welcomeProgress(ID)).toBe(0)
  })

  it('a replay (from Help) never changes the record and offers Close', () => {
    const onDone = vi.fn()
    render(<WelcomeScreens replay onDone={onDone} />)
    next()
    fireEvent.click(within(region()).getByRole('button', { name: 'Close' }))
    expect(onDone).toHaveBeenCalled()
    expect(window.localStorage.length).toBe(0)
  })
})
