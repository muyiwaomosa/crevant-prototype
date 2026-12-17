// @vitest-environment jsdom
// SP-PRODUCT-004B: the reaction screens React to this opens straight away (Record then preview, Upload, Write), the
// synced player, and the Record, Upload and Write options inside them. Publishing goes through the existing calls only (app_create_reaction and
// app_create_sequenced_reaction); uploads are faked here (the video pipeline has its own tests).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import type { ReactNode } from 'react'
import type { AppApi, ReactionOriginal } from './api'
import { AppApiProvider } from './AppApiContext'
import { ToastProvider } from '../components/ui'
import { ReactionFlow, UploadReaction, WriteReaction } from './reactionFlow'
import { ReactionPlayer, WrittenReactionPlayer } from './reactionPlayer'
import { ReactionModes, ReactToThis, defaultReactionHow, reactionWays } from './reactionChooser'
import { reactionTimeline } from './reactionTimeline'

const uploads = vi.hoisted(() => ({ n: 0 }))
vi.mock('./videoPrep', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./videoPrep')>()),
  prepareAndUpload: vi.fn(async () => ({ uploadId: `u${++uploads.n}` })),
}))

const videoOriginal: ReactionOriginal = {
  id: 'o1',
  author: { id: 'p1', username: 'priya', displayName: 'Priya Nair' },
  body: 'Third attempt at the focaccia',
  createdAt: '2026-12-12T10:00:00Z',
  media: { kind: 'video', width: 720, height: 1280, description: null, durationMs: 60_000, poster: false },
}
const textOriginal: ReactionOriginal = { ...videoOriginal, media: null }

function makeApi(extra: Partial<AppApi> = {}) {
  return {
    createReaction: vi.fn(async () => 'take-1'),
    createSequencedReaction: vi.fn(async () => 'take-2'),
    features: async () => null,
    ...extra,
  } as unknown as AppApi & { createReaction: ReturnType<typeof vi.fn>; createSequencedReaction: ReturnType<typeof vi.fn> }
}
function wrap(api: AppApi, node: ReactNode, path = '/app/post/o1') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AppApiProvider api={api}>
        <ToastProvider>
          <Routes>
            <Route path="*" element={node} />
          </Routes>
        </ToastProvider>
      </AppApiProvider>
    </MemoryRouter>,
  )
}

class FakeStream {
  tracks = [{ stop: vi.fn() }, { stop: vi.fn() }]
  getTracks() {
    return this.tracks
  }
}
class FakeRecorder {
  static isTypeSupported = (t: string) => t === 'video/webm'
  state = 'inactive'
  ondataavailable: ((e: { data: Blob }) => void) | null = null
  onstop: (() => void) | null = null
  start() {
    this.state = 'recording'
  }
  stop() {
    this.state = 'inactive'
    this.ondataavailable?.({ data: new Blob(['frames'], { type: 'video/webm' }) })
    this.onstop?.()
  }
}
let now = 1_000_000
beforeEach(() => {
  uploads.n = 0
  now = 1_000_000
  vi.spyOn(Date, 'now').mockImplementation(() => now)
  Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia: async () => new FakeStream(), enumerateDevices: async () => [] }, configurable: true })
  vi.stubGlobal('MediaRecorder', FakeRecorder)
  HTMLMediaElement.prototype.play = vi.fn(() => Promise.resolve()) as unknown as HTMLMediaElement['play']
  HTMLMediaElement.prototype.pause = vi.fn()
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

async function recordTwoSegments() {
  await waitFor(() => expect(screen.getByTestId('reaction-recorder').dataset.phase).toBe('ready'))
  fireEvent.click(screen.getByRole('button', { name: 'Start recording' }))
  now += 4000
  fireEvent.click(screen.getByRole('button', { name: 'Pause recording' }))
  await waitFor(() => expect(screen.getByTestId('reaction-recorder').dataset.phase).toBe('paused'))
  fireEvent.click(screen.getByRole('button', { name: 'Resume recording' }))
  now += 3000
  fireEvent.click(screen.getByRole('button', { name: 'Pause recording' }))
  await waitFor(() => expect(screen.getByTestId('reaction-recorder').dataset.phase).toBe('paused'))
  fireEvent.click(screen.getByRole('button', { name: 'Done, preview your reaction' }))
}

describe('Record a reaction, then the preview', () => {
  it('previews in the same synced player, needs a few words, and shares the joined segments as one reaction', async () => {
    const api = makeApi()
    const shared = vi.fn()
    wrap(api, <ReactionFlow how="record" original={videoOriginal} options={{ joining: true }} onShared={shared} onCancel={vi.fn()} onSwitch={vi.fn()} canUpload />)
    await recordTwoSegments()
    const preview = await screen.findByTestId('reaction-preview')
    const player = within(preview).getByTestId('reaction-player')
    expect(player.getAttribute('aria-label')).toBe("Your reaction to Priya Nair's video")
    expect(within(player).getAllByTestId('reaction-clip')).toHaveLength(2)
    // Founder decision (Dec 16): the original is the main picture; the reaction is the small window, in the corner
    // the member chose while recording.
    expect(within(player).getByTestId('reaction-original').dataset.position).toBe('main')
    expect(within(player).getByTestId('reaction-own').dataset.position).toBe('small')
    expect(within(player).getByTestId('reaction-own').dataset.corner).toBe('top-right')
    // One timeline for the whole reaction: 7 seconds, the join not shown.
    expect(within(player).getByTestId('reaction-scrubber').getAttribute('aria-valuetext')).toBe('0 seconds of 7 seconds')
    const share = screen.getByRole('button', { name: 'Share reaction' }) as HTMLButtonElement
    expect(share.disabled).toBe(true)
    fireEvent.change(screen.getByLabelText('Caption'), { target: { value: 'Too tight!' } })
    fireEvent.click(share)
    await waitFor(() => expect(shared).toHaveBeenCalledWith('take-2'))
    const [originalId, body, requestId, pieces] = api.createSequencedReaction.mock.calls[0]
    expect([originalId, body, typeof requestId]).toEqual(['o1', 'Too tight!', 'string'])
    // The original was paused at 0:00 throughout: the first piece holds it there, the second carries on from it.
    expect(pieces).toEqual([
      { placement: 'pause', at_ms: 0, upload_id: 'u1' },
      { placement: 'after', upload_id: 'u2' },
    ])
  })

  it('Back keeps the recording (paused camera); Retake asks "Start over?" and starts fresh', async () => {
    const api = makeApi()
    wrap(api, <ReactionFlow how="record" original={videoOriginal} options={{ joining: true }} onShared={vi.fn()} onCancel={vi.fn()} onSwitch={vi.fn()} canUpload />)
    await recordTwoSegments()
    await screen.findByTestId('reaction-preview')
    fireEvent.click(screen.getByRole('button', { name: 'Back to the camera' }))
    await waitFor(() => expect(screen.getByTestId('reaction-recorder').dataset.phase).toBe('paused'))
    expect(screen.getByTestId('reaction-status').textContent).toContain('Paused 0:07')
    fireEvent.click(screen.getByRole('button', { name: 'Done, preview your reaction' }))
    await screen.findByTestId('reaction-preview')
    fireEvent.click(screen.getByRole('button', { name: 'Retake' }))
    const sheet = await screen.findByTestId('reaction-retake-confirm')
    expect(sheet.textContent).toContain('Start over?')
    expect(sheet.textContent).toContain('Your recording will be removed.')
    fireEvent.click(within(sheet).getByTestId('reaction-retake-confirm-confirm'))
    await waitFor(() => expect(screen.getByTestId('reaction-recorder').dataset.phase).toBe('ready'))
  })

  it('without take_sequencing: one recording, shared as an ordinary video reaction with an optional caption', async () => {
    const api = makeApi()
    const shared = vi.fn()
    wrap(api, <ReactionFlow how="record" original={videoOriginal} options={{ joining: false }} onShared={shared} onCancel={vi.fn()} onSwitch={vi.fn()} canUpload />)
    await waitFor(() => expect(screen.getByTestId('reaction-recorder').dataset.phase).toBe('ready'))
    fireEvent.click(screen.getByRole('button', { name: 'Start recording' }))
    now += 2000
    fireEvent.click(screen.getByRole('button', { name: 'Stop recording' }))
    await screen.findByTestId('reaction-preview')
    expect(screen.queryByTestId('reaction-player')).toBeNull()
    expect(screen.getByLabelText('Caption (optional)')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Share reaction' }))
    await waitFor(() => expect(shared).toHaveBeenCalledWith('take-1'))
    expect(api.createReaction.mock.calls[0]).toEqual(['o1', '', expect.any(String), { uploadId: 'u1' }])
    expect(api.createSequencedReaction).not.toHaveBeenCalled()
  })

  it('a refused camera offers Upload instead and Write instead', async () => {
    Object.defineProperty(navigator, 'mediaDevices', {
      value: { getUserMedia: async () => Promise.reject(Object.assign(new Error('no'), { name: 'NotAllowedError' })), enumerateDevices: async () => [] },
      configurable: true,
    })
    const onSwitch = vi.fn()
    wrap(makeApi(), <ReactionFlow how="record" original={videoOriginal} options={{ joining: true }} onShared={vi.fn()} onCancel={vi.fn()} onSwitch={onSwitch} canUpload />)
    fireEvent.click(await screen.findByRole('button', { name: /Upload instead/ }))
    expect(onSwitch).toHaveBeenCalledWith('upload')
    fireEvent.click(screen.getByRole('button', { name: /Write instead/ }))
    expect(onSwitch).toHaveBeenCalledWith('write')
  })
})

describe('ReactionPlayer: the original pauses and plays where it did', () => {
  it('scrubbing moves both videos together; the original holds while it was paused during recording', async () => {
    const timeline = reactionTimeline(
      [
        { placement: 'alongside', atMs: 0, durationMs: 5000 },
        { placement: 'after', atMs: null, durationMs: 3000 },
        { placement: 'alongside', atMs: 5000, durationMs: 2000 },
      ],
      60_000,
    )
    render(
      <ReactionPlayer
        clips={['blob:a', 'blob:b', 'blob:c']}
        timeline={timeline}
        original={{ kind: 'video', src: 'https://x.test/o.mp4', poster: null, durationMs: 60_000 }}
        creditName="Priya Nair"
        label="Sam Moreau's reaction to Priya Nair's video"
      />,
    )
    const player = screen.getByRole('region', { name: "Sam Moreau's reaction to Priya Nair's video" })
    const orig = within(player).getByTestId('reaction-original-video') as HTMLVideoElement
    let t = 0
    Object.defineProperty(orig, 'currentTime', { get: () => t, set: (v: number) => (t = v), configurable: true })
    const play = HTMLMediaElement.prototype.play as unknown as ReturnType<typeof vi.fn>
    const pause = HTMLMediaElement.prototype.pause as unknown as ReturnType<typeof vi.fn>
    fireEvent.click(screen.getByRole('button', { name: 'Play reaction' }))
    await waitFor(() => expect(player.dataset.state).toBe('playing'))
    expect(play.mock.contexts).toContain(orig)
    // Into the part where the original was paused: it stands at 0:05 and is paused.
    pause.mockClear()
    fireEvent.change(screen.getByTestId('reaction-scrubber'), { target: { value: '6000' } })
    expect(t).toBe(5)
    expect(pause.mock.contexts).toContain(orig)
    expect(player.dataset.segment).toBe('1')
    expect(screen.getByTestId('reaction-scrubber').getAttribute('aria-valuetext')).toBe('6 seconds of 10 seconds')
    // And on, where it played again from the same frame.
    play.mockClear()
    fireEvent.change(screen.getByTestId('reaction-scrubber'), { target: { value: '9000' } })
    expect(t).toBe(6)
    expect(play.mock.contexts).toContain(orig)
    expect(player.dataset.segment).toBe('2')
  })

  it('an original that is gone says so, and the reaction still plays', () => {
    render(<ReactionPlayer clips={['blob:a']} timeline={reactionTimeline([{ placement: 'after', atMs: null, durationMs: 2000 }], null)} original={{ kind: 'gone' }} creditName="Priya" label="A reaction" />)
    expect(screen.getByTestId('reaction-original-gone').textContent).toBe('The original is no longer available')
    expect(screen.getByRole('button', { name: 'Play reaction' })).toBeTruthy()
  })
})

describe('Published reaction: the original is the main picture (founder decision, Dec 16)', () => {
  // Sam reacts from 0:12 of Priya's video: 5 s together, then 3 s with the original paused at 0:17, then 2 s together.
  const timeline = reactionTimeline(
    [
      { placement: 'alongside', atMs: 12_000, durationMs: 5000 },
      { placement: 'after', atMs: null, durationMs: 3000 },
      { placement: 'alongside', atMs: 17_000, durationMs: 2000 },
    ],
    60_000,
  )
  const label = "Sam Moreau's reaction to Priya Nair's video"
  function renderPlayer(over: Partial<Parameters<typeof ReactionPlayer>[0]> = {}) {
    render(
      <ReactionPlayer
        clips={['https://x.test/a.mp4', 'https://x.test/b.mp4', 'https://x.test/c.mp4']}
        clipPosters={['https://x.test/a.jpg', null, null]}
        timeline={timeline}
        original={{ kind: 'video', src: 'https://x.test/o.mp4', poster: 'https://x.test/o.jpg', durationMs: 60_000 }}
        creditName="Priya Nair"
        reactorName="Sam Moreau"
        label={label}
        {...over}
      />,
    )
    const player = screen.getByRole('region', { name: label })
    const orig = within(player).getByTestId('reaction-original-video') as HTMLVideoElement
    let at = 0
    Object.defineProperty(orig, 'currentTime', { get: () => at, set: (v: number) => (at = v), configurable: true })
    const clips = within(player).getAllByTestId('reaction-clip') as HTMLVideoElement[]
    const clipAt = clips.map(() => 0)
    clips.forEach((c, k) => Object.defineProperty(c, 'currentTime', { get: () => clipAt[k], set: (v: number) => (clipAt[k] = v), configurable: true }))
    return { player, orig, clips, origAt: () => at, clipAt }
  }
  const play = () => HTMLMediaElement.prototype.play as unknown as ReturnType<typeof vi.fn>
  const pause = () => HTMLMediaElement.prototype.pause as unknown as ReturnType<typeof vi.fn>

  it('before Play both show: the original fills the frame at the moment the reaction begins, the reaction is the small window with its poster; nothing plays', () => {
    const { player, orig, clips } = renderPlayer()
    expect(player.dataset.state).toBe('ready')
    expect(player.dataset.primary).toBe('original')
    expect(within(player).getByTestId('reaction-original').dataset.position).toBe('main')
    const own = within(player).getByTestId('reaction-own')
    expect(own.dataset.position).toBe('small')
    expect(own.dataset.corner).toBe('bottom-right')
    // The original's own frame at 0:12 (a media fragment read from its header), not its opening poster.
    expect(orig.getAttribute('src')).toBe('https://x.test/o.mp4#t=12.000')
    expect(orig.dataset.startMs).toBe('12000')
    expect(orig.getAttribute('poster')).toBeNull()
    expect(orig.getAttribute('preload')).toBe('metadata')
    expect(orig.muted).toBe(true)
    // The reaction's first clip shows its poster and reads nothing more; the later clips read nothing at all.
    expect(clips[0].getAttribute('poster')).toBe('https://x.test/a.jpg')
    expect(clips.map((c) => c.getAttribute('preload'))).toEqual(['none', 'none', 'none'])
    expect(play()).not.toHaveBeenCalled()
  })

  it('a reaction that begins at the start of the original shows its poster before Play', () => {
    const { orig } = renderPlayer({ timeline: reactionTimeline([{ placement: 'alongside', atMs: 0, durationMs: 5000 }], 60_000), clips: ['https://x.test/a.mp4'] })
    expect(orig.getAttribute('src')).toBe('https://x.test/o.mp4')
    expect(orig.getAttribute('poster')).toBe('https://x.test/o.jpg')
    expect(orig.getAttribute('preload')).toBe('none')
  })

  it('nothing is stretched, and the small window never covers the credit or a control', () => {
    const { player, orig, clips } = renderPlayer()
    for (const v of [orig, ...clips]) expect(v.className).toContain('object-contain')
    const frame = within(player).getByTestId('reaction-frame')
    // The one control is under the frame, never over the pictures.
    for (const id of ['reaction-toggle', 'reaction-scrubber', 'reaction-expand']) expect(frame.contains(within(player).getByTestId(id))).toBe(false)
    // The small window: 35% of the frame's height, 3:4, at most 40% of its width (about an eighth of the frame), so it
    // stays clear of the centre Play button down to 360 px.
    const own = within(player).getByTestId('reaction-own')
    for (const c of ['h-[35%]', 'aspect-[3/4]', 'max-w-[40%]']) expect(own.className).toContain(c)
    // The credit stays on the other side, never wider than the room the window leaves.
    const credit = within(player).getByTestId('reaction-original-credit')
    expect(credit.textContent).toBe('Original · Priya Nair')
    expect(credit.className).toContain('max-w-[calc(56%-1.5rem)]')
    expect(credit.dataset.side).toBe('left')
    fireEvent.click(within(player).getByRole('button', { name: 'Move Sam Moreau\'s reaction' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Move to top left' }))
    expect(within(player).getByTestId('reaction-own').dataset.corner).toBe('top-left')
    expect(credit.dataset.side).toBe('right')
    expect(credit.className).toContain('right-2')
  })

  it('a tap on the small window swaps the two and back, playing on in step; the original never leaves the screen', async () => {
    const { player, orig } = renderPlayer()
    fireEvent.click(within(player).getByRole('button', { name: `Play ${label}` }))
    await waitFor(() => expect(player.dataset.state).toBe('playing'))
    fireEvent.click(within(player).getByRole('button', { name: "Show Sam Moreau's reaction larger" }))
    expect(player.dataset.primary).toBe('reaction')
    expect(within(player).getByTestId('reaction-own').dataset.position).toBe('main')
    expect(within(player).getByTestId('reaction-original').dataset.position).toBe('small')
    // The same video element, still with its link: swapping never reloads or blanks the original.
    expect(within(player).getByTestId('reaction-original-video')).toBe(orig)
    expect(orig.getAttribute('src')).toBe('https://x.test/o.mp4#t=12.000')
    expect(player.dataset.state).toBe('playing')
    fireEvent.click(within(player).getByRole('button', { name: "Show Priya Nair's video larger" }))
    expect(player.dataset.primary).toBe('original')
  })

  it('full screen from the one control; Escape or the same button closes it', () => {
    const { player } = renderPlayer()
    const expand = within(player).getByRole('button', { name: 'Full screen' })
    fireEvent.click(expand)
    expect(player.dataset.expanded).toBe('')
    expect(player.getAttribute('role')).toBe('dialog')
    expect(player.getAttribute('aria-modal')).toBe('true')
    expect(document.activeElement).toBe(expand)
    expect(expand.getAttribute('aria-label')).toBe('Exit full screen')
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(player.dataset.expanded).toBeUndefined()
    fireEvent.click(expand)
    fireEvent.click(within(player).getByRole('button', { name: 'Exit full screen' }))
    expect(player.dataset.expanded).toBeUndefined()
  })

  it('the small window moves to another corner from its Move menu (keyboard and screen readers) or by a drag', () => {
    const { player } = renderPlayer()
    const move = within(player).getByRole('button', { name: "Move Sam Moreau's reaction" })
    expect(move.getAttribute('aria-haspopup')).toBe('menu')
    fireEvent.click(move)
    expect(move.getAttribute('aria-expanded')).toBe('true')
    const menu = screen.getByRole('menu', { name: "Move Sam Moreau's reaction" })
    const items = within(menu).getAllByRole('menuitem')
    expect(items.map((b) => b.textContent)).toEqual(['Move to top left', 'Move to top right', 'Move to bottom left'])
    expect(document.activeElement).toBe(items[0])
    fireEvent.keyDown(menu, { key: 'ArrowDown' })
    expect(document.activeElement).toBe(items[1])
    // Escape closes the menu only, and focus goes back to Move.
    fireEvent.keyDown(menu, { key: 'Escape' })
    expect(screen.queryByRole('menu')).toBeNull()
    expect(document.activeElement).toBe(move)
    fireEvent.click(move)
    fireEvent.click(screen.getByRole('menuitem', { name: 'Move to top right' }))
    expect(player.dataset.corner).toBe('top-right')
    expect(within(player).getByTestId('reaction-own').dataset.corner).toBe('top-right')
    expect(screen.getByTestId('reaction-announce').textContent).toBe("Sam Moreau's reaction moved to the top right")
    expect(document.activeElement).toBe(move)
    // A drag to the lower left of the frame puts it there; it doesn't swap.
    const frame = within(player).getByTestId('reaction-frame')
    frame.getBoundingClientRect = () => ({ left: 0, top: 0, width: 300, height: 400, right: 300, bottom: 400, x: 0, y: 0, toJSON: () => ({}) })
    // jsdom has no PointerEvent: a mouse event with the pointer fields stands in.
    if (!('PointerEvent' in window)) {
      class PointerEventStub extends MouseEvent {
        pointerId: number
        constructor(type: string, init: PointerEventInit = {}) {
          super(type, init)
          this.pointerId = init.pointerId ?? 0
        }
      }
      vi.stubGlobal('PointerEvent', PointerEventStub)
    }
    const swap = within(player).getByTestId('reaction-swap')
    fireEvent.pointerDown(swap, { clientX: 250, clientY: 40, pointerId: 1 })
    fireEvent.pointerMove(swap, { clientX: 120, clientY: 200, pointerId: 1 })
    fireEvent.pointerMove(swap, { clientX: 40, clientY: 350, pointerId: 1 })
    fireEvent.pointerUp(swap, { clientX: 40, clientY: 350, pointerId: 1 })
    fireEvent.click(swap)
    expect(player.dataset.corner).toBe('bottom-left')
    expect(player.dataset.primary).toBe('original')
    // A tap (no real movement) still swaps.
    fireEvent.pointerDown(swap, { clientX: 40, clientY: 350, pointerId: 1 })
    fireEvent.pointerUp(swap, { clientX: 42, clientY: 351, pointerId: 1 })
    fireEvent.click(swap)
    expect(player.dataset.primary).toBe('reaction')
    expect(player.dataset.corner).toBe('bottom-left')
  })

  it('one control drives both: one play and pause, one timeline', () => {
    const { player } = renderPlayer()
    expect(within(player).getAllByRole('slider')).toHaveLength(1)
    expect(within(player).getAllByRole('button', { name: /^(Play|Pause|Resume) reaction$/ })).toHaveLength(1)
  })

  it('stays in sync through pause, resume, seek and replay', async () => {
    const { player, orig, clips, origAt } = renderPlayer()
    fireEvent.click(within(player).getByRole('button', { name: `Play ${label}` }))
    await waitFor(() => expect(player.dataset.state).toBe('playing'))
    // Starts where the reaction began, both playing, sound on.
    expect(origAt()).toBe(12)
    expect(play().mock.contexts).toEqual(expect.arrayContaining([orig, clips[0]]))
    expect(orig.muted).toBe(false)
    // Pause: both stop where they are.
    pause().mockClear()
    fireEvent.click(within(player).getByRole('button', { name: 'Pause reaction' }))
    expect(player.dataset.state).toBe('paused')
    expect(pause().mock.contexts).toEqual(expect.arrayContaining([orig, clips[0]]))
    // Seek while paused into the part where the original was paused: it stands at 0:17 and stays paused.
    play().mockClear()
    fireEvent.change(within(player).getByTestId('reaction-scrubber'), { target: { value: '6000' } })
    expect(origAt()).toBe(17)
    expect(player.dataset.segment).toBe('1')
    expect(play()).not.toHaveBeenCalled()
    // Resume: the reaction plays on and the original stays paused, as it was while recording.
    fireEvent.click(within(player).getByRole('button', { name: 'Resume reaction' }))
    expect(player.dataset.state).toBe('playing')
    expect(play().mock.contexts).toContain(clips[1])
    expect(play().mock.contexts).not.toContain(orig)
    // Seek while playing into the last part: the original plays again from 0:18.
    play().mockClear()
    fireEvent.change(within(player).getByTestId('reaction-scrubber'), { target: { value: '9000' } })
    expect(origAt()).toBe(18)
    expect(play().mock.contexts).toContain(orig)
    // The end, then Watch again from the very start, in step.
    fireEvent.ended(clips[2])
    expect(player.dataset.state).toBe('ended')
    fireEvent.click(within(player).getByRole('button', { name: `Watch ${label} again` }))
    expect(player.dataset.state).toBe('playing')
    expect(origAt()).toBe(12)
    expect(player.dataset.segment).toBe('0')
  })

  it('the original stays on screen with its paused frame while the reaction carries on', async () => {
    const { player, orig } = renderPlayer()
    fireEvent.click(within(player).getByRole('button', { name: `Play ${label}` }))
    fireEvent.change(within(player).getByTestId('reaction-scrubber'), { target: { value: '6000' } })
    expect(player.dataset.segment).toBe('1')
    expect(within(player).getByTestId('reaction-original-video')).toBe(orig)
    expect(orig.getAttribute('src')).toBeTruthy()
    expect(within(player).getByTestId('reaction-original').className).not.toContain('hidden')
    expect(orig.className).not.toContain('invisible')
  })
})

describe('Upload a reaction', () => {
  const pickVideo = (ms = 20_000) => {
    const file = new File(['v'], 'mine.mp4', { type: 'video/mp4' })
    fireEvent.change(screen.getByTestId('reaction-upload-input'), { target: { files: [file] } })
    return { file, ms }
  }
  it('opens the picker straight away, then one "where should it start" control (default: together), and shares in sync', async () => {
    const click = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => undefined)
    const api = makeApi()
    const shared = vi.fn()
    wrap(api, <UploadReaction original={videoOriginal} options={{ joining: true }} onShared={shared} onCancel={vi.fn()} measure={async () => 20_000} />)
    expect(click).toHaveBeenCalled()
    pickVideo()
    const slider = (await screen.findByLabelText("Where should Priya's video start?")) as HTMLInputElement
    expect(slider.value).toBe('0')
    expect(slider.getAttribute('aria-valuetext')).toBe('From the start, together with your video')
    expect(slider.step).toBe('1000')
    fireEvent.change(slider, { target: { value: '6000' } })
    expect(slider.getAttribute('aria-valuetext')).toBe("From 6 seconds into Priya's video")
    expect(screen.getByTestId('reaction-player')).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Caption'), { target: { value: 'Watch the crumb' } })
    fireEvent.click(screen.getByRole('button', { name: 'Share reaction' }))
    await waitFor(() => expect(shared).toHaveBeenCalledWith('take-2'))
    expect(api.createSequencedReaction.mock.calls[0][3]).toEqual([{ placement: 'alongside', at_ms: 6000, upload_id: 'u1' }])
  })

  it('question 4 alternative: no control, both start together', async () => {
    vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => undefined)
    wrap(makeApi(), <UploadReaction original={videoOriginal} options={{ joining: true, uploadAlignment: false }} onShared={vi.fn()} onCancel={vi.fn()} measure={async () => 20_000} />)
    pickVideo()
    await screen.findByTestId('reaction-player')
    expect(screen.queryByTestId('reaction-upload-align')).toBeNull()
  })

  it('says plainly when the video is too long, and shares an ordinary video reaction without take_sequencing', async () => {
    vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => undefined)
    const api = makeApi()
    wrap(api, <UploadReaction original={videoOriginal} options={{ joining: false }} onShared={vi.fn()} onCancel={vi.fn()} measure={async () => 301_000} />)
    pickVideo()
    expect((await screen.findByTestId('reaction-upload-problem')).textContent).toBe('This video is longer than 5 minutes. Choose a shorter one.')
    cleanup()
    const shared = vi.fn()
    wrap(api, <UploadReaction original={videoOriginal} options={{ joining: false }} onShared={shared} onCancel={vi.fn()} measure={async () => 20_000} />)
    pickVideo()
    await screen.findByTestId('reaction-upload-video')
    expect(screen.queryByTestId('reaction-upload-align')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Share reaction' }))
    await waitFor(() => expect(shared).toHaveBeenCalledWith('take-1'))
    expect(api.createReaction.mock.calls[0][3]).toEqual({ uploadId: 'u1' })
  })
})

describe('Write a reaction', () => {
  it('one labelled box (280), the original credited above; shared as an ordinary reaction', async () => {
    const api = makeApi()
    const shared = vi.fn()
    wrap(api, <WriteReaction original={videoOriginal} options={{ joining: true }} onShared={shared} onCancel={vi.fn()} />)
    expect(screen.getByTestId('take-original-hero')).toBeTruthy()
    const box = screen.getByLabelText('Your reaction')
    const share = screen.getByRole('button', { name: 'Share reaction' }) as HTMLButtonElement
    expect(share.disabled).toBe(true)
    fireEvent.change(box, { target: { value: 'x'.repeat(281) } })
    expect(share.disabled).toBe(true)
    expect(screen.getByText('1 characters over the limit')).toBeTruthy()
    fireEvent.change(box, { target: { value: 'That crust colour!' } })
    expect(screen.getByTestId('reaction-write-count').textContent).toBe('18 / 280')
    fireEvent.click(share)
    await waitFor(() => expect(shared).toHaveBeenCalledWith('take-1'))
    expect(api.createReaction.mock.calls[0]).toEqual(['o1', 'That crust colour!', expect.any(String), null])
  })

  it('question 5: "Show at" (optional) shows the words over the video at that moment', async () => {
    const api = makeApi()
    wrap(api, <WriteReaction original={videoOriginal} options={{ joining: true }} onShared={vi.fn()} onCancel={vi.fn()} />)
    fireEvent.change(screen.getByLabelText('Your reaction'), { target: { value: 'The bubbles at 0:40' } })
    fireEvent.click(screen.getByLabelText("Show at a moment of Priya's video (optional)"))
    fireEvent.change(screen.getByTestId('reaction-write-at-time'), { target: { value: '40000' } })
    expect(screen.getByLabelText('Show at 0:40')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Share reaction' }))
    await waitFor(() => expect(api.createSequencedReaction).toHaveBeenCalled())
    expect(api.createSequencedReaction.mock.calls[0][3]).toEqual([{ placement: 'alongside', at_ms: 40_000, text: 'The bubbles at 0:40' }])
  })

  it('no "Show at" with the alternative answer, without take_sequencing, or for a text original', () => {
    for (const [original, options] of [
      [videoOriginal, { joining: true, writeShowAt: false }],
      [videoOriginal, { joining: false }],
      [textOriginal, { joining: true }],
    ] as const) {
      wrap(makeApi(), <WriteReaction original={original} options={options} onShared={vi.fn()} onCancel={vi.fn()} />)
      expect(screen.queryByTestId('reaction-write-at')).toBeNull()
      cleanup()
    }
  })
})

function Where() {
  const l = useLocation()
  return <p data-testid="where">{l.pathname + l.search}</p>
}

describe('Straight into the reaction (no chooser, founder decision of Dec 16)', () => {
  it('opens on Record where it is open, otherwise Upload, otherwise Write', () => {
    expect(defaultReactionHow({ record: true, upload: true, write: true })).toBe('record')
    expect(defaultReactionHow({ record: false, upload: true, write: true })).toBe('upload')
    expect(defaultReactionHow({ record: false, upload: false, write: true })).toBe('write')
  })

  it('which ways are open follows the switches', () => {
    expect(reactionWays({ takeCapture: true, liveCamera: true } as never, true)).toEqual({ record: true, upload: true, write: true })
    expect(reactionWays({ takeCapture: true, liveCamera: false } as never, true).record).toBe(false)
    expect(reactionWays({ takeCapture: false, liveCamera: true } as never, true).record).toBe(false)
    expect(reactionWays({ takeCapture: true, liveCamera: true } as never, false)).toEqual({ record: false, upload: false, write: true })
  })

  it('React to this is today’s link with take_v2 off; with it on, one tap opens the reaction screen, no sheet in between', async () => {
    const off = makeApi({ features: async () => ({ takeV2: false }) } as never)
    wrap(off, <ReactToThis postId="o1" authorName="Priya Nair" media={videoOriginal.media} className="x" />)
    await new Promise((r) => setTimeout(r, 0))
    expect(screen.getByRole('link', { name: 'React to this' }).getAttribute('href')).toBe('/app/new?take=o1')
    cleanup()
    const on = makeApi({ features: async () => ({ takeV2: true }) } as never)
    wrap(
      on,
      <>
        <ReactToThis postId="o1" authorName="Priya Nair" media={videoOriginal.media} className="x" />
        <Where />
      </>,
    )
    const button = await screen.findByRole('button', { name: "React to this, Priya Nair's video" })
    expect(button.getAttribute('aria-haspopup')).toBeNull()
    fireEvent.click(button)
    expect(screen.queryByRole('dialog')).toBeNull()
    // No video posts in this wrapper, so only Write is open: it opens on Write.
    expect(screen.getByTestId('where').textContent).toBe('/app/new?take=o1&how=write')
  })

  it('Record, Upload and Write: compact, the current one marked, a tap switches; only open ways are offered', () => {
    const onSwitch = vi.fn()
    wrap(makeApi(), <ReactionModes current="record" ways={{ record: true, upload: true, write: true }} onSwitch={onSwitch} tone="media" />)
    const group = screen.getByRole('group', { name: 'Ways to react' })
    const buttons = within(group).getAllByRole('button')
    expect(buttons.map((b) => b.textContent)).toEqual(['Record', 'Upload', 'Write'])
    expect(buttons.map((b) => b.getAttribute('aria-current'))).toEqual(['true', null, null])
    for (const b of buttons) expect(b.className).toContain('min-h-11')
    fireEvent.click(buttons[0])
    expect(onSwitch).not.toHaveBeenCalled()
    fireEvent.click(buttons[2])
    expect(onSwitch).toHaveBeenCalledWith('write')
    cleanup()
    wrap(makeApi(), <ReactionModes current="upload" ways={{ record: false, upload: true, write: true }} onSwitch={vi.fn()} tone="page" />)
    expect(within(screen.getByRole('group', { name: 'Ways to react' })).getAllByRole('button').map((b) => b.textContent)).toEqual(['Upload', 'Write'])
    cleanup()
    // One way only: nothing to switch to, so nothing shows.
    wrap(makeApi(), <ReactionModes current="write" ways={{ record: false, upload: false, write: true }} onSwitch={vi.fn()} tone="page" />)
    expect(screen.queryByTestId('reaction-modes')).toBeNull()
  })

  it('the camera opens with Record selected under the record button; Upload and Write are one tap away; once recording they go', async () => {
    const onSwitch = vi.fn()
    wrap(makeApi(), <ReactionFlow how="record" original={videoOriginal} options={{ joining: true }} onShared={vi.fn()} onCancel={vi.fn()} onSwitch={onSwitch} canUpload />)
    await waitFor(() => expect(screen.getByTestId('reaction-recorder').dataset.phase).toBe('ready'))
    const modes = screen.getByTestId('reaction-modes')
    expect(screen.getByTestId('reaction-bottom').contains(modes)).toBe(true)
    expect(within(modes).getByRole('button', { name: 'Record' }).getAttribute('aria-current')).toBe('true')
    // The record button is the one big control, named for what it does.
    expect(screen.getByRole('button', { name: 'Start recording' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Close' })).toBeTruthy()
    fireEvent.click(within(modes).getByRole('button', { name: 'Upload' }))
    expect(onSwitch).toHaveBeenCalledWith('upload')
    fireEvent.click(within(modes).getByRole('button', { name: 'Write' }))
    expect(onSwitch).toHaveBeenCalledWith('write')
    fireEvent.click(screen.getByRole('button', { name: 'Start recording' }))
    expect(screen.getByTestId('reaction-recorder').dataset.phase).toBe('recording')
    expect(screen.queryByTestId('reaction-modes')).toBeNull()
  })

  it('Upload and Write carry the same options under their heading, the current one marked', () => {
    const onSwitch = vi.fn()
    wrap(makeApi(), <ReactionFlow how="write" original={videoOriginal} options={{ joining: true }} onShared={vi.fn()} onCancel={vi.fn()} onSwitch={onSwitch} canUpload />)
    const modes = screen.getByTestId('reaction-modes')
    expect(screen.getByTestId('reaction-write').contains(modes)).toBe(true)
    expect(within(modes).getByRole('button', { name: 'Write' }).getAttribute('aria-current')).toBe('true')
    fireEvent.click(within(modes).getByRole('button', { name: 'Record' }))
    expect(onSwitch).toHaveBeenCalledWith('record')
    cleanup()
    wrap(makeApi(), <ReactionFlow how="upload" original={videoOriginal} options={{ joining: true }} onShared={vi.fn()} onCancel={vi.fn()} onSwitch={vi.fn()} canUpload ways={{ record: false, upload: true, write: true }} />)
    const m2 = screen.getByTestId('reaction-modes')
    expect(screen.getByTestId('reaction-upload').contains(m2)).toBe(true)
    expect(within(m2).getAllByRole('button').map((b) => b.textContent)).toEqual(['Upload', 'Write'])
  })

  it('a refused camera still leaves Upload and Write one tap away', async () => {
    Object.defineProperty(navigator, 'mediaDevices', {
      value: { getUserMedia: async () => Promise.reject(Object.assign(new Error('no'), { name: 'NotAllowedError' })), enumerateDevices: async () => [] },
      configurable: true,
    })
    const onSwitch = vi.fn()
    wrap(makeApi(), <ReactionFlow how="record" original={videoOriginal} options={{ joining: true }} onShared={vi.fn()} onCancel={vi.fn()} onSwitch={onSwitch} canUpload />)
    expect(await screen.findByRole('heading', { name: 'Camera access is off' })).toBeTruthy()
    fireEvent.click(screen.getByTestId('camera-help-upload'))
    expect(onSwitch).toHaveBeenCalledWith('upload')
    fireEvent.click(screen.getByTestId('camera-help-write'))
    expect(onSwitch).toHaveBeenCalledWith('write')
  })
})

/** An on-screen keyboard covering the bottom `px` of the window (window.visualViewport shrinks by that much). */
function keyboardUp(px: number) {
  const vv = Object.assign(new EventTarget(), { height: window.innerHeight - px, offsetTop: 0, width: window.innerWidth })
  vi.stubGlobal('visualViewport', vv)
  return vv
}

describe('Nothing overlaps, nothing below the fold (Dec 16)', () => {
  it('the preview is one full-screen layer: Back, the player, Caption, Share, Retake and Discard all on screen, no scrolling', async () => {
    wrap(makeApi(), <ReactionFlow how="record" original={videoOriginal} options={{ joining: true }} onShared={vi.fn()} onCancel={vi.fn()} onSwitch={vi.fn()} canUpload />)
    await recordTwoSegments()
    const preview = await screen.findByTestId('reaction-preview')
    // Over the page (and the app's bar), like the camera before it.
    expect(preview.parentElement).toBe(document.body)
    expect(preview.getAttribute('role')).toBe('dialog')
    expect(screen.getByRole('dialog', { name: 'Preview' })).toBe(preview)
    expect(preview.className).toContain('fixed')
    expect(preview.className).toContain('h-dvh')
    // The player takes the room the controls leave; the controls never shrink.
    const player = within(preview).getByTestId('reaction-player')
    expect(player.className).toContain('flex-1')
    expect(player.className).toContain('min-h-0')
    const caption = within(preview).getByLabelText('Caption') as HTMLTextAreaElement
    expect(caption.rows).toBe(1)
    expect(caption.getAttribute('aria-describedby')).toBeTruthy()
    expect(document.getElementById(caption.getAttribute('aria-describedby')!)!.textContent).toContain('A few words are needed')
    const controls = within(preview).getByRole('button', { name: 'Share reaction' }).parentElement!
    expect(controls.className).toContain('shrink-0')
    for (const name of ['Retake', 'Discard']) expect(controls.contains(within(preview).getByRole('button', { name }))).toBe(true)
    expect(within(preview).getByRole('button', { name: 'Back to the camera' })).toBeTruthy()
    expect(preview.style.height).toBe('')
    // Focus starts on its heading.
    expect(document.activeElement).toBe(within(preview).getByRole('heading', { name: 'Preview' }))
  })

  it('with the keyboard up the preview ends at the keyboard, so the caption and Share reaction stay in view', async () => {
    keyboardUp(300)
    wrap(makeApi(), <ReactionFlow how="record" original={videoOriginal} options={{ joining: true }} onShared={vi.fn()} onCancel={vi.fn()} onSwitch={vi.fn()} canUpload />)
    await recordTwoSegments()
    const preview = await screen.findByTestId('reaction-preview')
    expect(preview.style.height).toBe('calc(100dvh - 300px)')
    // The explanation line gives its room to the player (still read by screen readers).
    expect(within(preview).getByText(/This is exactly what others will see/).className).toContain('sr-only')
  })

  it('Write: Share reaction sits above the app\'s bar (and the keyboard); turning "Show at" on scrolls its slider clear of it', () => {
    const scrolled = vi.fn()
    Element.prototype.scrollIntoView = scrolled
    wrap(makeApi(), <WriteReaction original={videoOriginal} options={{ joining: true }} onShared={vi.fn()} onCancel={vi.fn()} />)
    const bar = screen.getByTestId('reaction-write-bar')
    expect(bar.contains(screen.getByRole('button', { name: 'Share reaction' }))).toBe(true)
    // As Create's toolbar: 92 px up on phones (over the floating bar), at the bottom from 900 px, above other content.
    expect(bar.className).toContain('sticky')
    expect(bar.className).toContain('bottom-[calc(env(safe-area-inset-bottom)+92px)]')
    expect(bar.className).toContain('desk:bottom-0')
    expect(bar.className).toContain('z-50')
    expect(bar.style.bottom).toBe('')
    expect(scrolled).not.toHaveBeenCalled()
    fireEvent.click(screen.getByLabelText("Show at a moment of Priya's video (optional)"))
    const block = screen.getByTestId('reaction-write-at')
    expect(scrolled).toHaveBeenCalledTimes(1)
    expect(scrolled.mock.contexts[0]).toBe(block)
    expect(scrolled.mock.calls[0][0]).toEqual({ block: 'nearest', behavior: 'smooth' })
    // Scrolled to (or focused), a field stops above Share reaction and the app's bar, not under them.
    for (const field of [block, screen.getByLabelText('Your reaction')]) expect(field.className).toContain('scroll-mb-[calc(env(safe-area-inset-bottom)+172px)]')
    // Moving the slider doesn't scroll again; turning it off and on again does.
    fireEvent.change(screen.getByTestId('reaction-write-at-time'), { target: { value: '12000' } })
    expect(scrolled).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByLabelText("Show at a moment of Priya's video (optional)"))
    fireEvent.click(screen.getByLabelText("Show at a moment of Priya's video (optional)"))
    expect(scrolled).toHaveBeenCalledTimes(2)
  })

  it('Write: with the keyboard up, Share reaction sits just above it', () => {
    keyboardUp(280)
    wrap(makeApi(), <WriteReaction original={videoOriginal} options={{ joining: true }} onShared={vi.fn()} onCancel={vi.fn()} />)
    expect(screen.getByTestId('reaction-write-bar').style.bottom).toBe('280px')
  })
})

describe('WrittenReactionPlayer: words shown at a moment play in sync with the original', () => {
  const words = 'Look at the dimples here!'
  function renderWritten(original: Parameters<typeof WrittenReactionPlayer>[0]['original'] = { kind: 'video', src: 'https://x.test/o.mp4', poster: null, durationMs: 60_000 }) {
    render(<WrittenReactionPlayer original={original} text={words} atMs={12_000} reactorName="Sam Moreau" creditName="Priya Nair" label="Sam Moreau's reaction to Priya Nair's video" />)
    return screen.getByRole('region', { name: "Sam Moreau's reaction to Priya Nair's video" })
  }

  it('the original fills the frame, ringed and credited; the words appear at their moment for 4 seconds, on its own clock', async () => {
    const player = renderWritten()
    const orig = within(player).getByTestId('written-reaction-original') as HTMLVideoElement
    let t = 0
    Object.defineProperty(orig, 'currentTime', { get: () => t, set: (v: number) => (t = v), configurable: true })
    const play = HTMLMediaElement.prototype.play as unknown as ReturnType<typeof vi.fn>
    const pause = HTMLMediaElement.prototype.pause as unknown as ReturnType<typeof vi.fn>
    expect(orig.getAttribute('aria-label')).toBe('Original by Priya Nair')
    expect(within(player).getByTestId('written-reaction-frame').className).toContain('ring-sp-secondary')
    expect(player.textContent).toContain('Original · Priya Nair')
    // Where the words are, marked on the timeline (12 s of 60 s).
    expect(within(player).getByTestId('written-reaction-mark').style.left).toBe('20%')
    fireEvent.click(within(player).getByRole('button', { name: "Play Sam Moreau's reaction to Priya Nair's video" }))
    await waitFor(() => expect(player.dataset.state).toBe('playing'))
    expect(play.mock.contexts).toContain(orig)
    const at = (s: number) => {
      t = s
      fireEvent.timeUpdate(orig)
    }
    at(11.5)
    expect(within(player).queryByTestId('written-reaction-words')).toBeNull()
    expect(screen.getByTestId('written-reaction-announce').textContent).toBe('')
    at(12.1)
    const shown = within(player).getByTestId('written-reaction-words')
    expect(shown.textContent).toContain('Sam Moreau at 0:12')
    expect(shown.textContent).toContain(words)
    expect(screen.getByTestId('written-reaction-announce').textContent).toBe(`Sam Moreau at 12 seconds: ${words}`)
    at(15.9)
    expect(within(player).getByTestId('written-reaction-words')).toBeTruthy()
    at(16.1)
    expect(within(player).queryByTestId('written-reaction-words')).toBeNull()
    // Scrubbing moves the original itself, so the words follow it: back into their moment.
    fireEvent.change(within(player).getByTestId('reaction-scrubber'), { target: { value: '13000' } })
    expect(t).toBe(13)
    expect(within(player).getByTestId('written-reaction-words')).toBeTruthy()
    expect(within(player).getByTestId('reaction-scrubber').getAttribute('aria-valuetext')).toBe("13 seconds of 1 minute, Sam Moreau's words at 12 seconds")
    // Pausing pauses the original (the words stay as they are).
    pause.mockClear()
    fireEvent.click(within(player).getByRole('button', { name: 'Pause reaction' }))
    expect(pause.mock.contexts).toContain(orig)
    expect(player.dataset.state).toBe('paused')
    // At the end: Watch again, from the start.
    fireEvent.ended(orig)
    expect(player.dataset.state).toBe('ended')
    fireEvent.click(within(player).getByRole('button', { name: "Watch Sam Moreau's reaction to Priya Nair's video again" }))
    expect(t).toBe(0)
    expect(player.dataset.state).toBe('playing')
  })

  it('an original that is gone says so and still shows the words with their moment', () => {
    render(<WrittenReactionPlayer original={{ kind: 'gone' }} text={words} atMs={12_000} reactorName="Sam Moreau" creditName="Priya Nair" label="A reaction" />)
    expect(screen.getByTestId('reaction-original-gone').textContent).toBe('The original is no longer available')
    expect(screen.getByTestId('written-reaction-player').textContent).toContain(`Sam Moreau at 0:12: ${words}`)
    expect(screen.queryByRole('button', { name: 'Play reaction' })).toBeNull()
  })
})
