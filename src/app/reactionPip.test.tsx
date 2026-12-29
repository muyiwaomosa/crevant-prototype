// @vitest-environment jsdom
// SP-PRODUCT-005 UI corrections (founder review, Dec 19; reaction_identity): the reaction's floating window. Before
// playback it is locked in its corner and a touch on it scrolls the feed (no drag, no pointer capture, touch-action
// pan-y); while playing it moves only by a deliberate drag on its visible move handle (a labelled button, also moved
// from corner to corner by the arrow keys), held inside the main picture and clear of the timeline bar, and it settles
// in the nearest corner on release. Off (no identity), the window drags as before (reactionFlow.test.tsx).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import {
  PIP_CONTROLS_RESERVE,
  PIP_IMMERSIVE_SIZE,
  PIP_INSET,
  PLAY_ABOVE_BAR,
  REACTION_MEDIA_FRAME,
  ReactionPlayer,
  WrittenReactionPlayer,
  ORIGINAL_SOUND_VOLUME,
  clampPipOffset,
  clipSource,
  reactionVideoFit,
  cornerByKey,
  nearestCorner,
  pipMovable,
  reactionMediaStyle,
  type Box,
} from './reactionPlayer'
import { reactionTimeline } from './reactionTimeline'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

beforeEach(() => {
  HTMLMediaElement.prototype.play = vi.fn(() => Promise.resolve()) as unknown as HTMLMediaElement['play']
  HTMLMediaElement.prototype.pause = vi.fn()
  // jsdom has no PointerEvent: a mouse event with the pointer fields stands in.
  if (!('PointerEvent' in window)) {
    class PointerEventStub extends MouseEvent {
      pointerId: number
      pointerType: string
      constructor(type: string, init: PointerEventInit = {}) {
        super(type, init)
        this.pointerId = init.pointerId ?? 0
        this.pointerType = init.pointerType ?? 'touch'
      }
    }
    vi.stubGlobal('PointerEvent', PointerEventStub)
  }
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const FRAME: Box = { left: 0, top: 0, width: 360, height: 270 }
// The window in its default corner (bottom-right, 12px in, 64px above the bottom for the timeline bar).
const PIP: Box = { left: 360 - 12 - 138, top: 270 - 64 - 173, width: 138, height: 173 }

describe('the floating window geometry (pure)', () => {
  it('moves only while playing with the switch on; always as before with it off', () => {
    expect(pipMovable(true, false)).toBe(false)
    expect(pipMovable(true, true)).toBe(true)
    expect(pipMovable(false, false)).toBe(true)
    expect(pipMovable(false, true)).toBe(true)
  })

  it('is held inside the main picture and above the timeline bar', () => {
    expect(PIP_INSET).toBe(12)
    expect(PIP_CONTROLS_RESERVE).toBe(64)
    expect(clampPipOffset(FRAME, PIP, -40, -10)).toEqual({ dx: -40, dy: -10 })
    // Far past the right and bottom edges: held at its corner (it cannot go over the timeline bar).
    expect(clampPipOffset(FRAME, PIP, 500, 500)).toEqual({ dx: 0, dy: 0 })
    // Far past the left and top edges: held 12px inside.
    const held = clampPipOffset(FRAME, PIP, -1000, -1000)
    expect(PIP.left + held.dx).toBe(12)
    expect(PIP.top + held.dy).toBe(12)
    // A window taller than the room: pinned to the top inset, never pushed outside.
    const tall: Box = { left: 12, top: 12, width: 100, height: 260 }
    expect(clampPipOffset(FRAME, tall, 0, 50)).toEqual({ dx: 0, dy: 0 })
  })

  it('settles in the nearest corner, and the arrow keys move it corner to corner', () => {
    expect(nearestCorner(FRAME, 20, 20)).toBe('top-left')
    expect(nearestCorner(FRAME, 340, 20)).toBe('top-right')
    expect(nearestCorner(FRAME, 20, 260)).toBe('bottom-left')
    expect(nearestCorner(FRAME, 340, 260)).toBe('bottom-right')
    expect(cornerByKey('bottom-right', 'ArrowLeft')).toBe('bottom-left')
    expect(cornerByKey('bottom-left', 'ArrowUp')).toBe('top-left')
    expect(cornerByKey('top-left', 'ArrowRight')).toBe('top-right')
    expect(cornerByKey('top-right', 'ArrowDown')).toBe('bottom-right')
    expect(cornerByKey('top-right', 'Enter')).toBeNull()
  })
})

describe('the floating window in the player (reaction_identity on)', () => {
  // Splitpost v8.3: the floating window is the picture-in-picture layout (stacked is the default; tested below).
  beforeEach(() => window.localStorage.setItem('splitpost.reaction_layout', 'pip'))
  afterEach(() => window.localStorage.clear())
  const timeline = reactionTimeline(
    [
      { placement: 'alongside', atMs: 12_000, durationMs: 5000 },
      { placement: 'after', atMs: null, durationMs: 3000 },
    ],
    60_000,
  )
  const label = "Rosa Diaz's reaction to Grace Ade's video"
  function renderPlayer() {
    render(
      <ReactionPlayer
        clips={['https://x.test/a.mp4', 'https://x.test/b.mp4']}
        timeline={timeline}
        original={{ kind: 'video', src: 'https://x.test/o.mp4', poster: null, durationMs: 60_000, aspect: 4 / 3 }}
        creditName="Grace Ade"
        reactorName="Rosa Diaz"
        label={label}
        identity
      />,
    )
    const player = screen.getByRole('region', { name: label })
    const frame = within(player).getByTestId('reaction-frame')
    const hit = within(player).getByTestId('reaction-pip-hit')
    frame.getBoundingClientRect = () => ({ ...FRAME, right: FRAME.width, bottom: FRAME.height, x: 0, y: 0, toJSON: () => ({}) })
    hit.getBoundingClientRect = () => ({ ...PIP, right: PIP.left + PIP.width, bottom: PIP.top + PIP.height, x: PIP.left, y: PIP.top, toJSON: () => ({}) })
    return { player, frame, hit, swap: within(player).getByTestId('reaction-swap') }
  }
  const playIt = (player: HTMLElement) => fireEvent.click(within(player).getByRole('button', { name: `Play ${label}` }))
  const translate = (el: HTMLElement) => {
    const m = /translate\((-?[\d.]+)px, (-?[\d.]+)px\)/.exec(el.style.transform)
    return m ? { dx: Number(m[1]), dy: Number(m[2]) } : null
  }

  it('locked before playback: no move handle, the window marked locked, in its default corner', () => {
    const { player, hit } = renderPlayer()
    expect(player.dataset.state).toBe('ready')
    expect(within(player).queryByTestId('reaction-move')).toBeNull()
    expect(hit.dataset.locked).toBe('')
    expect(player.dataset.corner).toBe('bottom-right')
  })

  it('before playback a touch on the window scrolls the feed: pan-y, no pointer capture, no default prevented, no movement', () => {
    const { player, hit, swap } = renderPlayer()
    expect(swap.className.split(/\s+/)).toContain('touch-pan-y')
    expect(swap.className.split(/\s+/)).not.toContain('touch-none')
    const capture = vi.fn()
    swap.setPointerCapture = capture
    // A vertical swipe that starts on the window (as a feed scroll does).
    expect(fireEvent.pointerDown(swap, { clientX: 280, clientY: 120, pointerId: 1, pointerType: 'touch' })).toBe(true)
    expect(fireEvent.pointerMove(swap, { clientX: 280, clientY: 40, pointerId: 1, pointerType: 'touch' })).toBe(true)
    expect(fireEvent.pointerMove(swap, { clientX: 20, clientY: 10, pointerId: 1, pointerType: 'touch' })).toBe(true)
    expect(fireEvent.pointerUp(swap, { clientX: 20, clientY: 10, pointerId: 1, pointerType: 'touch' })).toBe(true)
    expect(capture).not.toHaveBeenCalled()
    expect(hit.style.transform).toBe('')
    expect(player.dataset.corner).toBe('bottom-right')
    // A plain tap still swaps the two, as before.
    fireEvent.click(swap)
    expect(player.dataset.primary).toBe('reaction')
  })

  it('during playback the window itself still never drags; only its handle does', () => {
    const { player, hit, swap } = renderPlayer()
    playIt(player)
    expect(player.dataset.state).toBe('playing')
    expect(hit.dataset.locked).toBeUndefined()
    fireEvent.pointerDown(swap, { clientX: 280, clientY: 120, pointerId: 1 })
    fireEvent.pointerMove(swap, { clientX: 40, clientY: 30, pointerId: 1 })
    fireEvent.pointerUp(swap, { clientX: 40, clientY: 30, pointerId: 1 })
    expect(hit.style.transform).toBe('')
    expect(player.dataset.corner).toBe('bottom-right')
    // The handle: visible, labelled, 44px, and the only part that captures the pointer (touch-action none).
    const handle = within(player).getByRole('button', { name: "Move Rosa Diaz's reaction" })
    expect(handle.dataset.testid).toBe('reaction-move')
    expect(handle.className.split(/\s+/)).toEqual(expect.arrayContaining(['size-11', 'touch-none']))
    const capture = vi.fn()
    handle.setPointerCapture = capture
    fireEvent.pointerDown(handle, { clientX: 330, clientY: 50, pointerId: 2 })
    expect(capture).toHaveBeenCalledWith(2)
    fireEvent.pointerMove(handle, { clientX: 250, clientY: 40, pointerId: 2 })
    expect(hit.dataset.dragging).toBe('')
    fireEvent.pointerMove(handle, { clientX: 120, clientY: 30, pointerId: 2 })
    fireEvent.pointerUp(handle, { clientX: 120, clientY: 30, pointerId: 2 })
    // The click that follows a drag doesn't open the menu.
    fireEvent.click(handle)
    expect(screen.queryByRole('menu')).toBeNull()
    expect(player.dataset.corner).toBe('top-left')
    expect(within(player).getByTestId('reaction-own').dataset.corner).toBe('top-left')
    expect(screen.getByTestId('reaction-announce').textContent).toBe('Moved to the top left')
    expect(hit.style.transform).toBe('')
  })

  it('a drag is held inside the main picture and clear of the timeline bar, and snaps back into a corner when pulled out', () => {
    const { player, hit } = renderPlayer()
    playIt(player)
    const handle = within(player).getByTestId('reaction-move')
    fireEvent.pointerDown(handle, { clientX: 330, clientY: 50, pointerId: 3 })
    // Pulled far out past the bottom and right: held at its corner (offset 0, 0).
    fireEvent.pointerMove(handle, { clientX: 900, clientY: 900, pointerId: 3 })
    expect(translate(hit)).toEqual({ dx: 0, dy: 0 })
    // Pulled far out past the top and left: held 12px inside.
    fireEvent.pointerMove(handle, { clientX: -900, clientY: -900, pointerId: 3 })
    const t = translate(hit)!
    expect(PIP.left + t.dx).toBe(PIP_INSET)
    expect(PIP.top + t.dy).toBe(PIP_INSET)
    expect(PIP.top + t.dy + PIP.height).toBeLessThanOrEqual(FRAME.height - PIP_CONTROLS_RESERVE)
    fireEvent.pointerUp(handle, { clientX: -900, clientY: -900, pointerId: 3 })
    expect(player.dataset.corner).toBe('top-left')
  })

  it('the handle from the keyboard while playing: the arrow keys move it corner to corner; Enter opens the Move menu', () => {
    const { player } = renderPlayer()
    playIt(player)
    const handle = within(player).getByTestId('reaction-move')
    expect(handle.getAttribute('aria-keyshortcuts')).toBe('ArrowUp ArrowDown ArrowLeft ArrowRight')
    fireEvent.keyDown(handle, { key: 'ArrowUp' })
    expect(player.dataset.corner).toBe('top-right')
    fireEvent.keyDown(handle, { key: 'ArrowLeft' })
    expect(player.dataset.corner).toBe('top-left')
    fireEvent.click(handle)
    expect(screen.getByRole('menu', { name: "Move Rosa Diaz's reaction" })).toBeTruthy()
  })

  it('locked again once paused: the handle goes and an open menu closes', () => {
    const { player, hit } = renderPlayer()
    playIt(player)
    fireEvent.click(within(player).getByTestId('reaction-move'))
    expect(screen.getByRole('menu')).toBeTruthy()
    fireEvent.click(within(player).getByRole('button', { name: 'Pause reaction' }))
    expect(screen.queryByRole('menu')).toBeNull()
    expect(within(player).queryByTestId('reaction-move')).toBeNull()
    expect(hit.dataset.locked).toBe('')
  })

  it('the controls stay above the window: the timeline bar and Play sit over it (z-30 over z-20)', () => {
    const { player, hit } = renderPlayer()
    expect(hit.className.split(/\s+/)).toContain('z-20')
    expect(within(player).getByTestId('reaction-controls').className.split(/\s+/)).toContain('z-30')
    expect(within(player).getByTestId('reaction-play').className.split(/\s+/)).toContain('z-30')
    expect(within(player).getByTestId('reaction-own').className.split(/\s+/)).toContain('bottom-16')
  })

  it('the window is never taller than the frame less its inset and the controls bar, so it stays inside a short video', () => {
    const { hit } = renderPlayer()
    // Splitpost v8.3 (founder, Dec 26): small, 30% of the frame's width (it was 64% of its height and covered half a
    // landscape original), and still never taller than the frame less its inset and the controls bar.
    expect(PIP_IMMERSIVE_SIZE).toBe('w-[30%] max-h-[calc(100%-4.75rem)]')
    // 4.75rem = PIP_INSET (12px) + PIP_CONTROLS_RESERVE (64px).
    expect((PIP_INSET + PIP_CONTROLS_RESERVE) / 16).toBe(4.75)
    expect(hit.className.split(/\s+/)).toEqual(expect.arrayContaining(PIP_IMMERSIVE_SIZE.split(' ')))
    expect(hit.className).not.toMatch(/(^|\s)h-\[64%\]|h-\[min\(64%/)
  })

  it('Play is centred in the picture above the controls bar, so a short 16:9 frame never puts it into the bar', () => {
    const { player } = renderPlayer()
    const play = within(player).getByTestId('reaction-play').className.split(/\s+/)
    expect(PLAY_ABOVE_BAR).toBe('top-[calc(50%-1.625rem)]')
    expect(play).toContain(PLAY_ABOVE_BAR)
    expect(play).not.toContain('top-1/2')
  })
})

describe('the reaction media frame follows the viewport height (reaction_identity on)', () => {
  beforeEach(() => window.localStorage.setItem('splitpost.reaction_layout', 'pip'))
  afterEach(() => window.localStorage.clear())
  it('the frame carries the responsive rule and keeps its shape (its width follows from the height it is given)', () => {
    expect(REACTION_MEDIA_FRAME.split(' ')).toEqual(['reaction-media-frame', 'mx-auto'])
    const s = reactionMediaStyle(16 / 9)
    expect(s.aspectRatio).toBe(String(16 / 9))
    expect(s.width).toBe(`min(100%, calc(var(--reaction-media-max-h) * ${16 / 9}))`)
    const timeline = reactionTimeline([{ placement: 'after', atMs: null, durationMs: 3000 }], 10_000)
    render(
      <ReactionPlayer
        clips={['https://x.test/a.mp4']}
        timeline={timeline}
        original={{ kind: 'video', src: 'https://x.test/o.mp4', poster: null, durationMs: 10_000, aspect: 3 / 4 }}
        creditName="Grace Ade"
        reactorName="Rosa Diaz"
        label="r"
        identity
      />,
    )
    const frame = screen.getByTestId('reaction-frame')
    expect(frame.className.split(/\s+/)).toEqual(expect.arrayContaining(['reaction-media-frame', 'mx-auto']))
    expect(frame.className).not.toMatch(/68dvh/)
    expect(frame.style.aspectRatio).toBe(String(3 / 4))
    // Founder request (Dec 24): the main picture is whole (contain); the floating window is filled (cover), never a
    // thin strip on navy.
    expect(screen.getByTestId('reaction-original-video').className.split(/\s+/)).toContain('object-contain')
    expect(screen.getByTestId('reaction-original-video').getAttribute('data-fit')).toBe('contain')
    expect(screen.getByTestId('reaction-clip').className.split(/\s+/)).toContain('object-cover')
    expect(screen.getByTestId('reaction-clip').className.split(/\s+/)).not.toContain('object-contain')
    expect(screen.getByTestId('reaction-clip').getAttribute('data-fit')).toBe('cover')
    expect(screen.getByRole('button', { name: 'Full screen' }).getAttribute('aria-pressed')).toBe('false')
    cleanup()
    render(<WrittenReactionPlayer original={{ kind: 'video', src: 'https://x.test/o.mp4', poster: null, durationMs: 10_000, aspect: 16 / 9 }} text="Yes" atMs={2000} reactorName="Rosa Diaz" creditName="Grace Ade" label="w" identity />)
    expect(screen.getByTestId('written-reaction-frame').className.split(/\s+/)).toContain('reaction-media-frame')
    expect(screen.getByRole('button', { name: 'Full screen' })).toBeTruthy()
  })

  it('the rule: about 58% of the viewport at most, less on a short phone, never under 180px, svh where supported, safe areas accounted for', () => {
    const css = readFileSync(join(process.cwd(), 'src/index.css'), 'utf8')
    const block = css.slice(css.indexOf('.reaction-media-frame {'))
    expect(block).toMatch(/--reaction-media-max-h: max\(180px, min\(58vh, calc\(100vh - 290px - env\(safe-area-inset-top\) - env\(safe-area-inset-bottom\)\)\)\);/)
    expect(block).toMatch(/max-height: var\(--reaction-media-max-h\);/)
    expect(block).toMatch(/@supports \(height: 100svh\) \{\s*\.reaction-media-frame \{\s*--reaction-media-max-h: max\(180px, min\(58svh, calc\(100svh - 290px - env\(safe-area-inset-top\) - env\(safe-area-inset-bottom\)\)\)\);/)
    const maxH = (h: number) => Math.max(180, Math.min(0.58 * h, h - 290))
    expect(Math.round(maxH(844))).toBe(490)
    expect(maxH(568)).toBe(278)
  })

  it('off: the frame and the window are exactly as before', () => {
    const timeline = reactionTimeline([{ placement: 'after', atMs: null, durationMs: 3000 }], 10_000)
    render(<ReactionPlayer clips={['https://x.test/a.mp4']} timeline={timeline} original={{ kind: 'video', src: 'https://x.test/o.mp4', poster: null, durationMs: 10_000 }} creditName="G" label="r" />)
    const frame = screen.getByTestId('reaction-frame')
    expect(frame.className).toMatch(/aspect-\[3\/4\]/)
    expect(frame.className).not.toMatch(/reaction-media-frame/)
    expect(within(screen.getByTestId('reaction-pip-hit')).getByTestId('reaction-swap').className.split(/\s+/)).toContain('touch-none')
  })
})

// Founder request (Dec 24): the Floating card's reaction window is filled, shows a picture before Play, and the
// original's sound can be lowered or muted while the reaction plays.
describe('the floating window fills its frame and shows a picture before Play', () => {
  beforeEach(() => window.localStorage.setItem('splitpost.reaction_layout', 'pip'))
  afterEach(() => window.localStorage.clear())
  const timeline = reactionTimeline([{ placement: 'after', atMs: null, durationMs: 3000 }], 10_000)
  const renderIt = (props: Partial<Parameters<typeof ReactionPlayer>[0]> = {}) =>
    render(
      <ReactionPlayer
        clips={['https://x.test/a.mp4']}
        timeline={timeline}
        original={{ kind: 'video', src: 'https://x.test/o.mp4', poster: 'https://x.test/o.jpg', durationMs: 10_000, aspect: 16 / 9 }}
        creditName="Grace Ade"
        reactorName="Rosa Diaz"
        label="Rosa's reaction"
        identity
        {...props}
      />,
    )

  it('the rule: cover only in the floating window with the switch on, contain in the main picture and full screen', () => {
    expect(reactionVideoFit(true, true, false)).toBe('cover')
    expect(reactionVideoFit(true, false, false)).toBe('contain')
    expect(reactionVideoFit(true, true, true)).toBe('contain')
    expect(reactionVideoFit(false, true, false)).toBe('contain')
  })

  it('swapped, the original fills the window and the reaction is whole; full screen shows both whole', () => {
    renderIt()
    fireEvent.click(screen.getByTestId('reaction-swap'))
    expect(screen.getByTestId('reaction-player').getAttribute('data-primary')).toBe('reaction')
    expect(screen.getByTestId('reaction-original-video').getAttribute('data-fit')).toBe('cover')
    expect(screen.getByTestId('reaction-original-video').className.split(/\s+/)).toContain('object-cover')
    expect(screen.getByTestId('reaction-clip').getAttribute('data-fit')).toBe('contain')
    fireEvent.click(screen.getByRole('button', { name: 'Full screen' }))
    for (const v of [screen.getByTestId('reaction-original-video'), screen.getByTestId('reaction-clip')]) {
      expect(v.getAttribute('data-fit')).toBe('contain')
      expect(v.className.split(/\s+/)).toContain('object-contain')
    }
  })

  it('off: both videos stay whole, as before', () => {
    renderIt({ identity: false })
    for (const v of [screen.getByTestId('reaction-original-video'), screen.getByTestId('reaction-clip')]) expect(v.className.split(/\s+/)).toContain('object-contain')
  })

  it('a clip with a poster shows it; one without shows its first frame from its header', () => {
    expect(clipSource('https://x.test/a.mp4', 'https://x.test/a.jpg')).toBe('https://x.test/a.mp4')
    expect(clipSource('https://x.test/a.mp4', null)).toBe('https://x.test/a.mp4#t=0.1')
    expect(clipSource('blob:https://x.test/1', null)).toBe('blob:https://x.test/1')
    expect(clipSource('https://x.test/a.mp4#t=2', null)).toBe('https://x.test/a.mp4#t=2')
    renderIt({ clipPosters: ['https://x.test/a.jpg'] })
    const withPoster = screen.getByTestId('reaction-clip')
    expect(withPoster.getAttribute('poster')).toBe('https://x.test/a.jpg')
    expect(withPoster.getAttribute('src')).toBe('https://x.test/a.mp4')
    expect(withPoster.getAttribute('preload')).toBe('none')
    cleanup()
    renderIt({ clipPosters: [null] })
    const without = screen.getByTestId('reaction-clip')
    expect(without.getAttribute('poster')).toBeNull()
    expect(without.getAttribute('src')).toBe('https://x.test/a.mp4#t=0.1')
    expect(without.getAttribute('preload')).toBe('metadata')
  })
})

describe("the original's sound under a recorded reaction", () => {
  const timeline = reactionTimeline([{ placement: 'alongside', atMs: 0, durationMs: 3000 }], 10_000)
  const renderIt = (identity = true) =>
    render(
      <ReactionPlayer
        clips={['https://x.test/a.mp4']}
        timeline={timeline}
        original={{ kind: 'video', src: 'https://x.test/o.mp4', poster: null, durationMs: 10_000, aspect: 16 / 9 }}
        creditName="Grace Ade"
        reactorName="Rosa Diaz"
        label="Rosa's reaction"
        identity={identity}
      />,
    )
  beforeEach(() => window.localStorage.clear())

  it('one labelled 44px control cycles full, lowered, muted; only the original changes, and the choice is remembered', () => {
    renderIt()
    const original = screen.getByTestId('reaction-original-video') as HTMLVideoElement
    const clip = screen.getByTestId('reaction-clip') as HTMLVideoElement
    const control = screen.getByRole('button', { name: 'Original sound: full' })
    expect(control.tagName).toBe('BUTTON')
    expect(control.className.split(/\s+/)).toContain('size-11')
    expect(control.getAttribute('title')).toBe('Original sound: full. Change to lowered')
    // Silent before Play, as before.
    expect(original.muted).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: "Play Rosa's reaction" }))
    expect(original.muted).toBe(false)
    expect(original.volume).toBe(1)
    fireEvent.click(control)
    expect(control.getAttribute('aria-label')).toBe('Original sound: lowered')
    expect(control.getAttribute('data-level')).toBe('lowered')
    expect(original.volume).toBe(ORIGINAL_SOUND_VOLUME.lowered)
    expect(ORIGINAL_SOUND_VOLUME.lowered).toBe(0.2)
    expect(original.muted).toBe(false)
    expect(screen.getByTestId('reaction-announce').textContent).toBe("Grace Ade's original sound lowered")
    fireEvent.click(control)
    expect(control.getAttribute('aria-label')).toBe('Original sound: muted')
    expect(original.muted).toBe(true)
    // The reaction's own sound is never touched.
    expect(clip.muted).toBe(false)
    expect(clip.volume).toBe(1)
    expect(window.localStorage.getItem('splitpost.reaction_original_sound')).toBe('muted')
    cleanup()
    renderIt()
    expect(screen.getByRole('button', { name: 'Original sound: muted' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Original sound: muted' }))
    expect(screen.getByRole('button', { name: 'Original sound: full' })).toBeTruthy()
    expect(window.localStorage.getItem('splitpost.reaction_original_sound')).toBeNull()
  })

  it('it sits in the controls bar, reached by Tab like the others; not shown with the switch off or for a photo original', () => {
    renderIt()
    const bar = screen.getByTestId('reaction-controls')
    const names = within(bar).getAllByRole('button').map((b) => b.getAttribute('aria-label'))
    expect(names).toEqual(['Play reaction', 'Original sound: full', 'Full screen'])
    expect(screen.getByTestId('reaction-original-sound').getAttribute('tabindex')).toBeNull()
    cleanup()
    renderIt(false)
    expect(screen.queryByTestId('reaction-original-sound')).toBeNull()
    cleanup()
    render(<ReactionPlayer clips={['https://x.test/a.mp4']} timeline={timeline} original={{ kind: 'still', node: <span />, aspect: 1 }} creditName="G" reactorName="R" label="r" identity />)
    expect(screen.queryByTestId('reaction-original-sound')).toBeNull()
  })
})

describe('Splitpost v8.3: stacked (the default) and picture in picture, never overlapping when stacked', () => {
  beforeEach(() => window.localStorage.clear())
  afterEach(() => window.localStorage.clear())
  const timeline = reactionTimeline([{ placement: 'alongside', atMs: 2000, durationMs: 5000 }], 20_000)
  const label = "Olu Ade's reaction to Eden Moss's video"
  const renderAt = (aspect: number) =>
    render(
      <ReactionPlayer
        clips={['https://x.test/a.mp4']}
        timeline={timeline}
        original={{ kind: 'video', src: 'https://x.test/o.mp4', poster: null, durationMs: 20_000, aspect }}
        creditName="Eden Moss"
        reactorName="Olu Ade"
        label={label}
        identity
        leadWithReaction
      />,
    )
  const parts = () => {
    const player = screen.getByRole('region', { name: label })
    return {
      player,
      frame: within(player).getByTestId('reaction-frame'),
      original: within(player).getByTestId('reaction-original'),
      own: within(player).getByTestId('reaction-own'),
      controls: within(player).getByTestId('reaction-controls'),
    }
  }
  const cls = (el: HTMLElement) => el.className.split(/\s+/)

  it.each([
    ['landscape 16:9', 16 / 9, 'above'],
    ['portrait 3:4', 3 / 4, 'beside'],
    ['square', 1, 'beside'],
  ] as const)('%s: each picture in its own frame (grid cells, nothing absolute over the other), no window, controls under both', (_n, aspect, stack) => {
    renderAt(aspect)
    const { player, frame, original, own, controls } = parts()
    expect(player.dataset.layout).toBe('stacked')
    expect(frame.dataset.stack).toBe(stack)
    expect(cls(frame)).toContain('grid')
    expect(cls(frame)).toContain(stack === 'above' ? 'grid-cols-1' : 'grid-cols-2')
    // Neither cell is positioned over the other (both relative grid children), and there is no floating window.
    for (const el of [original, own]) {
      expect(cls(el)).toContain('relative')
      expect(cls(el)).not.toContain('absolute')
      expect(el.dataset.position).toBe('main')
    }
    expect(within(player).queryByTestId('reaction-pip-hit')).toBeNull()
    // The original at its own shape, whole; beside it the reaction takes the same height, under a landscape one 4:3.
    expect(original.style.aspectRatio).toBe(String(aspect))
    expect(own.style.aspectRatio).toBe(String(stack === 'above' ? 4 / 3 : aspect))
    expect((within(player).getByTestId('reaction-original-video') as HTMLVideoElement).dataset.fit).toBe('contain')
    // The controls never cover either video: outside the frame, on their own bar.
    expect(frame.contains(controls)).toBe(false)
    expect(cls(controls)).not.toContain('absolute')
    // Stacked starts with the original first, even where the reaction leads in picture in picture.
    expect(player.dataset.primary).toBe('original')
    expect(within(player).getByTestId('reaction-own-credit').textContent).toBe('Reaction · Olu')
    expect(within(player).getByTestId('reaction-original-credit').textContent).toBe('Original · Eden')
  })

  it('the toggle switches to picture in picture and is remembered on this device; back to stacked clears it', () => {
    renderAt(16 / 9)
    const pip = screen.getByRole('button', { name: 'Picture in picture' })
    expect(pip.getAttribute('aria-pressed')).toBe('false')
    expect(screen.getByTestId('reaction-layout-stacked').getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(pip)
    expect(window.localStorage.getItem('splitpost.reaction_layout')).toBe('pip')
    expect(parts().player.dataset.layout).toBe('pip')
    expect(within(parts().player).getByTestId('reaction-pip-hit').className.split(/\s+/)).toEqual(expect.arrayContaining(PIP_IMMERSIVE_SIZE.split(' ')))
    cleanup()
    // A new player (another reaction, a reload) opens in the remembered layout.
    renderAt(3 / 4)
    expect(parts().player.dataset.layout).toBe('pip')
    fireEvent.click(screen.getByTestId('reaction-layout-stacked'))
    expect(window.localStorage.getItem('splitpost.reaction_layout')).toBeNull()
    expect(parts().player.dataset.layout).toBe('stacked')
  })

  it('swap works in both layouts: stacked puts the reaction first; picture in picture makes it the large picture', () => {
    renderAt(16 / 9)
    const bar = screen.getByRole('button', { name: "Swap Eden Moss's video and Olu Ade's reaction" })
    expect(bar.className.split(/\s+/)).toContain('min-h-11')
    fireEvent.click(bar)
    expect(parts().player.dataset.primary).toBe('reaction')
    expect(cls(parts().original)).toContain('order-last')
    expect(screen.getByTestId('reaction-announce').textContent).toBe("Olu Ade's reaction first")
    fireEvent.click(bar)
    expect(parts().player.dataset.primary).toBe('original')
    fireEvent.click(screen.getByTestId('reaction-layout-pip'))
    fireEvent.click(screen.getByRole('button', { name: "Show Olu Ade's reaction larger" }))
    expect(parts().player.dataset.primary).toBe('reaction')
    expect(parts().own.dataset.position).toBe('main')
    fireEvent.click(screen.getByRole('button', { name: "Swap Eden Moss's video and Olu Ade's reaction" }))
    expect(parts().player.dataset.primary).toBe('original')
  })

  it('with reaction_identity off the player is as before: no layout row, the window as it was', () => {
    render(<ReactionPlayer clips={['https://x.test/a.mp4']} timeline={timeline} original={{ kind: 'video', src: 'https://x.test/o.mp4', poster: null, durationMs: 20_000 }} creditName="Eden Moss" reactorName="Olu Ade" label={label} />)
    expect(screen.queryByTestId('reaction-layout-bar')).toBeNull()
    expect(screen.getByTestId('reaction-pip-hit')).toBeTruthy()
    expect(screen.getByTestId('reaction-player').dataset.layout).toBeUndefined()
  })
})
