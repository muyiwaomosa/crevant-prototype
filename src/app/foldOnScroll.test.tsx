// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FOLD, useFoldOnScroll } from './designV2'

// SP-PRODUCT-004 (VISUAL-BASELINE.md, Staging jitter, Dec 14): the header's points strip must change only on a
// deliberate scroll, never because of its own movement, never from overscroll bounce, and never repeatedly while the
// feed is still.

let now = 0
let pageHeight = 5000
const VIEWPORT = 800
const STRIP = 44

function Probe({ log }: { log: boolean[] }) {
  const folded = useFoldOnScroll(true)
  log.push(folded)
  return <div data-folded={folded ? 'true' : 'false'} data-testid="probe" />
}

function scrollTo(y: number) {
  act(() => {
    Object.defineProperty(window, 'scrollY', { value: y, configurable: true })
    window.dispatchEvent(new Event('scroll'))
  })
}

const wait = (ms: number) => {
  now += ms
}

const changes = (log: boolean[]) => log.filter((v, i) => i > 0 && v !== log[i - 1]).length

beforeEach(() => {
  now = 0
  pageHeight = 5000
  vi.spyOn(performance, 'now').mockImplementation(() => now)
  Object.defineProperty(window, 'innerHeight', { value: VIEWPORT, configurable: true })
  Object.defineProperty(document.documentElement, 'scrollHeight', { get: () => pageHeight, configurable: true })
  Object.defineProperty(window, 'scrollY', { value: 0, configurable: true })
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('useFoldOnScroll', () => {
  it('folds only after a deliberate scroll down, and unfolds only after a deliberate scroll back up', () => {
    const log: boolean[] = []
    const { getByTestId } = render(<Probe log={log} />)
    const probe = getByTestId('probe')
    scrollTo(200)
    expect(probe.dataset.folded).toBe('true')
    wait(FOLD.settleMs + 1)
    // A small nudge up is not a decision.
    scrollTo(200 - (FOLD.intent - 1))
    expect(probe.dataset.folded).toBe('true')
    // Further down, then a deliberate scroll up from that turning point.
    scrollTo(600)
    scrollTo(600 - FOLD.intent)
    expect(probe.dataset.folded).toBe('false')
    // Near the top the strip always shows.
    wait(FOLD.settleMs + 1)
    scrollTo(1000)
    expect(probe.dataset.folded).toBe('true')
    scrollTo(FOLD.top - 1)
    expect(probe.dataset.folded).toBe('false')
  })

  it('small movements never fold the strip (a reader adjusting their place)', () => {
    const log: boolean[] = []
    render(<Probe log={log} />)
    scrollTo(300)
    wait(FOLD.settleMs + 1)
    scrollTo(300 - FOLD.intent)
    const before = changes(log)
    wait(FOLD.settleMs + 1)
    for (let i = 0; i < 40; i++) scrollTo(i % 2 ? 268 + 20 : 268)
    expect(changes(log)).toBe(before)
  })

  it('regression: the header settling cannot toggle the strip again (the jitter loop)', () => {
    // Emulates the old layout: each change moves the page by the strip's height, which the browser answers with a
    // scroll event in the opposite direction. The old hook (8px threshold, no settling) flipped on every one of them.
    const log: boolean[] = []
    function Loop() {
      const folded = useFoldOnScroll(true)
      log.push(folded)
      return <div data-folded={folded ? 'true' : 'false'} />
    }
    render(<Loop />)
    let shown = false
    let y = 400
    scrollTo(y)
    // The feed is stationary from here on: only the browser's own answers to the header moving arrive.
    for (let i = 0; i < 40; i++) {
      const folded = log[log.length - 1]
      if (folded !== shown) {
        y += folded ? -STRIP : STRIP
        shown = folded
      }
      wait(16)
      scrollTo(y)
    }
    expect(changes(log)).toBe(1)
    expect(log[log.length - 1]).toBe(true)
  })

  it('regression: rubber-band bounce at the bottom of the feed does not unfold or refold the strip', () => {
    const log: boolean[] = []
    const { getByTestId } = render(<Probe log={log} />)
    pageHeight = 3000
    const bottom = pageHeight - VIEWPORT
    scrollTo(bottom - 400)
    wait(FOLD.settleMs + 1)
    scrollTo(bottom)
    expect(getByTestId('probe').dataset.folded).toBe('true')
    const before = changes(log)
    // iOS and trackpads overshoot past the end and spring back.
    for (const over of [30, 70, 120, 60, 10, 0, 90, 0]) {
      wait(16)
      scrollTo(bottom + over)
    }
    expect(changes(log)).toBe(before)
    expect(getByTestId('probe').dataset.folded).toBe('true')
  })

  it('regression: twenty seconds of a stationary feed produce no change at all', () => {
    const log: boolean[] = []
    render(<Probe log={log} />)
    scrollTo(900)
    wait(FOLD.settleMs + 1)
    const before = changes(log)
    for (let i = 0; i < 1200; i++) {
      wait(16)
      scrollTo(900 + (i % 3) - 1)
    }
    expect(changes(log)).toBe(before)
  })
})
