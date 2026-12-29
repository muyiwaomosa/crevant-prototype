// @vitest-environment jsdom
// SP-PRODUCT-004B: Record a reaction (layout A). Real cameras can't run in CI: a fake stream and recorder prove the
// logic (states, the original's own play and pause while recording, joining, undo, limits, help when refused), not
// real device behaviour, which is part of acceptance on Staging.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { useState } from 'react'
import type { ReactionOriginal } from './api'
import { CameraHelp, RecordReaction, groupSegments, pipShape, type RecordedClip, type RecorderPolicy } from './reactionRecorder'
import type { Corner } from './reactionPlayer'
import { encodePieces, originalAt, reactionTimeline } from './reactionTimeline'

const videoOriginal: ReactionOriginal = {
  id: 'o1',
  author: { id: 'p1', username: 'priya', displayName: 'Priya Nair' },
  body: 'Third attempt at the focaccia',
  createdAt: '2026-12-12T10:00:00Z',
  media: { kind: 'video', width: 720, height: 1280, description: null, durationMs: 60_000, poster: false },
}
const textOriginal: ReactionOriginal = { ...videoOriginal, media: null }

class FakeTrack {
  stopped = false
  stop() {
    this.stopped = true
  }
}
class FakeStream {
  tracks = [new FakeTrack(), new FakeTrack()]
  getTracks() {
    return this.tracks
  }
}
class FakeRecorder {
  static isTypeSupported = (t: string) => t === 'video/webm'
  static all: FakeRecorder[] = []
  state: 'inactive' | 'recording' = 'inactive'
  ondataavailable: ((e: { data: Blob }) => void) | null = null
  onstop: (() => void) | null = null
  onerror: (() => void) | null = null
  constructor(public stream: FakeStream) {
    FakeRecorder.all.push(this)
  }
  start() {
    this.state = 'recording'
  }
  stop() {
    this.state = 'inactive'
    this.ondataavailable?.({ data: new Blob(['frames'], { type: 'video/webm' }) })
    this.onstop?.()
  }
}

let stream: FakeStream
let now = 1_000_000
const getUserMedia = vi.fn()
const plays = vi.fn()
const pauses = vi.fn()
beforeEach(() => {
  stream = new FakeStream()
  FakeRecorder.all = []
  now = 1_000_000
  originalTime = 0
  vi.spyOn(Date, 'now').mockImplementation(() => now)
  getUserMedia.mockReset()
  getUserMedia.mockImplementation(async () => stream)
  Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia, enumerateDevices: async () => [{ kind: 'videoinput' }, { kind: 'videoinput' }] }, configurable: true })
  vi.stubGlobal('MediaRecorder', FakeRecorder)
  plays.mockReset()
  pauses.mockReset()
  HTMLMediaElement.prototype.play = function (this: HTMLMediaElement) {
    plays(this)
    return Promise.resolve()
  } as unknown as HTMLMediaElement['play']
  HTMLMediaElement.prototype.pause = function (this: HTMLMediaElement) {
    pauses(this)
  }
  window.localStorage.clear()
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

type Props = Partial<Parameters<typeof RecordReaction>[0]>
function Host(props: Props & { start?: RecordedClip[] }) {
  const [clips, setClips] = useState<RecordedClip[]>(props.start ?? [])
  const [corner, setCorner] = useState<Corner>('top-right')
  return (
    <RecordReaction
      original={videoOriginal}
      joining
      onDone={vi.fn()}
      onClose={vi.fn()}
      {...props}
      clips={clips}
      onClips={(c) => {
        setClips(c)
        props.onClips?.(c)
      }}
      corner={corner}
      onCorner={setCorner}
    />
  )
}
const renderRecorder = (props: Props & { start?: RecordedClip[] } = {}) => render(<Host {...props} />)
const recorder = () => screen.getByTestId('reaction-recorder')
const phase = () => recorder().dataset.phase
const said = () => screen.getByTestId('reaction-announce').textContent
const pip = () => screen.getByTestId('reaction-pip-video') as HTMLVideoElement
let originalTime = 0
function wireOriginal() {
  Object.defineProperty(pip(), 'currentTime', { get: () => originalTime, set: (v: number) => (originalTime = v), configurable: true })
}
const clip = (segment: number, durationMs = 1000, originalAtMs = 0, originalPlaying = true): RecordedClip => ({
  file: new File(['x'], 'c.webm', { type: 'video/webm' }),
  url: `blob:${segment}-${Math.random()}`,
  durationMs,
  originalAtMs,
  originalPlaying,
  segment,
})

describe('Record a reaction: Ready', () => {
  it('opens the front camera with sound, full screen; only close, the record button and the original’s own play show', async () => {
    renderRecorder()
    await waitFor(() => expect(phase()).toBe('ready'))
    expect(getUserMedia).toHaveBeenCalledWith({ video: { facingMode: { ideal: 'user' } }, audio: true })
    expect(screen.getByRole('dialog', { name: "Record a reaction to Priya's video" })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Close' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Start recording' }).className).toContain('size-[88px]')
    expect(screen.getByRole('button', { name: "Play Priya's video" })).toBeTruthy()
    expect(screen.getByTestId('reaction-status').textContent).toBe('Reacting to Priya')
    // The secondary controls wait for a tap.
    expect(recorder().dataset.revealed).toBeUndefined()
    expect((await screen.findByTestId('reaction-flip')).className).toContain('opacity-0')
    expect(screen.getByTestId('reaction-pip-move').className).toContain('opacity-0')
    expect(screen.queryByTestId('reaction-done')).toBeNull()
    expect(screen.queryByTestId('reaction-undo')).toBeNull()
  })

  it('a tap reveals flip, move and the headphones tip (once), and they fade again after a few seconds', async () => {
    renderRecorder()
    await waitFor(() => expect(phase()).toBe('ready'))
    await screen.findByTestId('reaction-flip')
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    fireEvent.click(screen.getByTestId('reaction-reveal'))
    expect(recorder().dataset.revealed).toBe('')
    expect(screen.getByTestId('reaction-flip').className).toContain('opacity-100')
    expect(screen.getByTestId('reaction-tip').textContent).toContain("headphones keep Priya's sound out")
    act(() => void vi.advanceTimersByTime(4000))
    expect(recorder().dataset.revealed).toBeUndefined()
    expect(screen.queryByTestId('reaction-tip')).toBeNull()
    fireEvent.click(screen.getByTestId('reaction-reveal'))
    expect(screen.queryByTestId('reaction-tip')).toBeNull()
  })

  it('question 3 alternative: the original is lowered while recording and no tip is shown', async () => {
    renderRecorder({ policy: { onPause: 'keeps_playing', undo: true, sound: 'lowered' } })
    await waitFor(() => expect(phase()).toBe('ready'))
    fireEvent.click(screen.getByTestId('reaction-reveal'))
    expect(screen.queryByTestId('reaction-tip')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Start recording' }))
    await waitFor(() => expect(pip().volume).toBe(0.2))
  })

  it('the original moves to any corner from its own menu (for people who can’t drag)', async () => {
    renderRecorder()
    await waitFor(() => expect(phase()).toBe('ready'))
    fireEvent.click(screen.getByRole('button', { name: "Move Priya's video" }))
    fireEvent.click(within(screen.getByRole('menu')).getByRole('menuitem', { name: 'Move to bottom left' }))
    expect(screen.getByTestId('reaction-pip').dataset.corner).toBe('bottom-left')
    expect(said()).toBe("Priya's video moved to the bottom left")
  })
})

// Founder report (Production, Dec 26): a landscape original showed in a portrait window while recording, cut at the
// sides, so the reactor never saw the whole video. The window now takes the original's own shape and contains it.
describe('Record a reaction: the original at its own shape', () => {
  const withSize = (width: number, height: number, kind: 'video' | 'photo' = 'video'): ReactionOriginal => ({
    ...videoOriginal,
    media: kind === 'video' ? { kind, width, height, description: null, durationMs: 60_000, poster: false } : { kind, width, height, description: null },
  })
  it('pipShape: landscape, square and portrait, held between 9:16 and 16:9; no size (or words) keeps 3:4', () => {
    expect(pipShape(withSize(1920, 1080).media)).toEqual({ ratio: 1920 / 1080, kind: 'landscape' })
    expect(pipShape(withSize(1280, 720).media).kind).toBe('landscape')
    expect(pipShape(withSize(1080, 1080).media)).toEqual({ ratio: 1, kind: 'square' })
    expect(pipShape(withSize(1080, 1350).media).kind).toBe('portrait')
    expect(pipShape(withSize(720, 1280).media)).toEqual({ ratio: 720 / 1280, kind: 'portrait' })
    expect(pipShape(withSize(3000, 1000).media).ratio).toBeCloseTo(16 / 9)
    expect(pipShape(withSize(500, 3000).media).ratio).toBeCloseTo(9 / 16)
    expect(pipShape(withSize(0, 0).media)).toEqual({ ratio: 3 / 4, kind: 'portrait' })
    expect(pipShape(null)).toEqual({ ratio: 3 / 4, kind: 'portrait' })
  })
  it.each([
    ['landscape', 1920, 1080, 'w-[62%]'],
    ['square', 1080, 1080, 'w-[44%]'],
    ['portrait', 720, 1280, 'w-[36%]'],
  ] as const)('a %s video original: the window takes its shape and shows it whole (contain, never cover)', async (kind, w, h, width) => {
    renderRecorder({ original: withSize(w, h) })
    await waitFor(() => expect(phase()).toBe('ready'))
    const pip = screen.getByTestId('reaction-pip')
    expect(pip.dataset.shape).toBe(kind)
    expect(pip.className).toContain(width)
    const video = screen.getByTestId('reaction-pip-video')
    expect(video.className).toContain('object-contain')
    expect(video.className).not.toMatch(/object-cover|aspect-\[3\/4\]/)
    expect(video.style.aspectRatio).toBe(String(Math.min(16 / 9, Math.max(9 / 16, w / h))))
  })
  it('a landscape photo original is framed at its own shape too', async () => {
    renderRecorder({ original: withSize(1600, 900, 'photo') })
    await waitFor(() => expect(phase()).toBe('ready'))
    expect(screen.getByTestId('reaction-pip').dataset.shape).toBe('landscape')
    expect(screen.getByTestId('reaction-pip-photo').style.aspectRatio).toBe(String(1600 / 900))
  })
  it('a written original keeps the 3:4 window', async () => {
    renderRecorder({ original: textOriginal })
    await waitFor(() => expect(phase()).toBe('ready'))
    expect(screen.getByTestId('reaction-pip').dataset.shape).toBe('portrait')
    expect(screen.queryByTestId('reaction-pip-video')).toBeNull()
  })
})

describe('Record a reaction: Recording and Paused', () => {
  it('records with a red pill and the time; flip is gone; Pause pauses, says where, and offers Resume, Done and Undo', async () => {
    renderRecorder()
    await waitFor(() => expect(phase()).toBe('ready'))
    fireEvent.click(screen.getByRole('button', { name: 'Start recording' }))
    expect(phase()).toBe('recording')
    expect(said()).toBe('Recording')
    expect(screen.queryByTestId('reaction-flip')).toBeNull()
    expect(screen.getByTestId('reaction-status').className).toContain('bg-danger')
    now += 27_000
    await act(async () => void (await new Promise((r) => setTimeout(r, 300))))
    expect(screen.getByTestId('reaction-status').textContent).toContain('Recording 0:27')
    fireEvent.click(screen.getByRole('button', { name: 'Pause recording' }))
    await waitFor(() => expect(phase()).toBe('paused'))
    // The spoken time needs the finished segment's length, so it follows the recorder's own stop (an awaited step
    // after the phase changes): wait for that same exact sentence, not for any announcement.
    await waitFor(() => expect(said()).toBe('Paused at 27 seconds'))
    expect(screen.getByTestId('reaction-status').textContent).toContain('Paused 0:27')
    expect(screen.getByText('Carry on and it joins this same reaction')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Resume recording' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Done, preview your reaction' })).toBeTruthy()
    expect(screen.getByTestId('reaction-undo')).toBeTruthy()
    // Paused: the secondary controls stay.
    expect(recorder().dataset.revealed).toBe('')
    expect(screen.getByTestId('reaction-flip').className).toContain('opacity-100')
  })

  it('the original pauses and plays on its own while the reaction keeps recording, and the preview replays those pauses in sync', async () => {
    const onDone = vi.fn()
    renderRecorder({ onDone })
    await waitFor(() => expect(phase()).toBe('ready'))
    wireOriginal()
    // The original plays first, then the member starts recording.
    fireEvent.click(screen.getByRole('button', { name: "Play Priya's video" }))
    expect(plays).toHaveBeenCalledWith(pip())
    fireEvent.click(screen.getByRole('button', { name: 'Start recording' }))
    expect(FakeRecorder.all).toHaveLength(1)
    // 5 s in, the member pauses the original only.
    now += 5000
    originalTime = 5
    fireEvent.click(screen.getByRole('button', { name: "Pause Priya's video" }))
    await waitFor(() => expect(FakeRecorder.all).toHaveLength(2))
    expect(pauses).toHaveBeenCalledWith(pip())
    expect(phase()).toBe('recording')
    expect(FakeRecorder.all[1].state).toBe('recording')
    expect(said()).toBe("Priya's video paused")
    // 3 s talking over the paused original, then it plays on, still recording.
    now += 3000
    fireEvent.click(screen.getByRole('button', { name: "Play Priya's video" }))
    await waitFor(() => expect(FakeRecorder.all).toHaveLength(3))
    expect(phase()).toBe('recording')
    now += 2000
    originalTime = 7
    fireEvent.click(screen.getByRole('button', { name: 'Pause recording' }))
    await waitFor(() => expect(phase()).toBe('paused'))
    // One segment, three pieces: the recording never stopped (one recorded bit in the bar).
    fireEvent.click(screen.getByRole('button', { name: 'Done, preview your reaction' }))
    await waitFor(() => expect(onDone).toHaveBeenCalled())
    const clips = onDone.mock.calls[0][0] as RecordedClip[]
    expect(clips.map((c) => [c.durationMs, c.originalAtMs, c.originalPlaying, c.segment])).toEqual([
      [5000, 0, true, 1],
      [3000, 5000, false, 1],
      [2000, 5000, true, 1],
    ])
    // The pieces as stored, and the timeline the preview and Home play from them.
    const encoded = encodePieces(clips, 60_000)!
    expect(encoded).toEqual([{ placement: 'alongside', atMs: 0 }, { placement: 'after' }, { placement: 'alongside', atMs: 5000 }])
    const t = reactionTimeline(encoded.map((e, i) => ({ placement: e.placement, atMs: e.atMs ?? null, durationMs: clips[i].durationMs })), 60_000)
    expect(originalAt(t, 4000, 60_000)).toEqual({ atMs: 4000, playing: true })
    expect(originalAt(t, 6500, 60_000)).toEqual({ atMs: 5000, playing: false })
    expect(originalAt(t, 9000, 60_000)).toEqual({ atMs: 6000, playing: true })
    // The camera is released once the recording is done.
    expect(stream.tracks.every((x) => x.stopped)).toBe(true)
  })

  it('question 1 (default): pausing the recording leaves the original playing; resuming starts a new piece where it really is', async () => {
    const onClips = vi.fn()
    renderRecorder({ onClips })
    await waitFor(() => expect(phase()).toBe('ready'))
    wireOriginal()
    fireEvent.click(screen.getByRole('button', { name: "Play Priya's video" }))
    fireEvent.click(screen.getByRole('button', { name: 'Start recording' }))
    now += 4000
    pauses.mockClear()
    fireEvent.click(screen.getByRole('button', { name: 'Pause recording' }))
    await waitFor(() => expect(phase()).toBe('paused'))
    expect(pauses).not.toHaveBeenCalledWith(pip())
    originalTime = 12
    fireEvent.click(screen.getByRole('button', { name: 'Resume recording' }))
    now += 4000
    fireEvent.click(screen.getByRole('button', { name: 'Pause recording' }))
    await waitFor(() => expect(onClips).toHaveBeenCalledTimes(2))
    const clips = onClips.mock.calls[1][0] as RecordedClip[]
    expect(clips.map((c) => [c.originalAtMs, c.originalPlaying, c.segment])).toEqual([
      [0, true, 1],
      [12_000, true, 2],
    ])
  })

  it('question 1 alternative: pausing the recording pauses the original, and resuming plays it again', async () => {
    const policy: RecorderPolicy = { onPause: 'pauses_too', undo: true, sound: 'member' }
    renderRecorder({ policy })
    await waitFor(() => expect(phase()).toBe('ready'))
    wireOriginal()
    fireEvent.click(screen.getByRole('button', { name: "Play Priya's video" }))
    fireEvent.click(screen.getByRole('button', { name: 'Start recording' }))
    now += 4000
    pauses.mockClear()
    plays.mockClear()
    fireEvent.click(screen.getByRole('button', { name: 'Pause recording' }))
    await waitFor(() => expect(phase()).toBe('paused'))
    expect(pauses).toHaveBeenCalledWith(pip())
    expect(screen.getByRole('button', { name: "Play Priya's video" })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Resume recording' }))
    expect(plays).toHaveBeenCalledWith(pip())
    expect(screen.getByRole('button', { name: "Pause Priya's video" })).toBeTruthy()
  })

  it('Undo last segment (question 2): confirmed, removes only the last segment, and says what is left', async () => {
    const onClips = vi.fn()
    renderRecorder({ onClips })
    await waitFor(() => expect(phase()).toBe('ready'))
    fireEvent.click(screen.getByRole('button', { name: 'Start recording' }))
    now += 27_000
    fireEvent.click(screen.getByRole('button', { name: 'Pause recording' }))
    await waitFor(() => expect(phase()).toBe('paused'))
    fireEvent.click(screen.getByRole('button', { name: 'Resume recording' }))
    now += 5000
    fireEvent.click(screen.getByRole('button', { name: 'Pause recording' }))
    await waitFor(() => expect(onClips).toHaveBeenCalledTimes(2))
    fireEvent.click(screen.getByTestId('reaction-undo'))
    const sheet = await screen.findByTestId('reaction-undo-confirm')
    expect(sheet.textContent).toContain('Remove the last segment?')
    fireEvent.click(within(sheet).getByTestId('reaction-undo-confirm-confirm'))
    await waitFor(() => expect(said()).toBe('Last segment removed, 0:27 recorded'))
    expect((onClips.mock.calls.at(-1)![0] as RecordedClip[]).map((c) => c.durationMs)).toEqual([27_000])
    expect(phase()).toBe('paused')
    // Undo again: nothing left, back to Ready.
    fireEvent.click(screen.getByTestId('reaction-undo'))
    fireEvent.click(within(await screen.findByTestId('reaction-undo-confirm')).getByTestId('reaction-undo-confirm-confirm'))
    await waitFor(() => expect(phase()).toBe('ready'))
    expect(said()).toBe('Last segment removed, 0:00 recorded')
  })

  it('question 2 alternative: no Undo on the paused screen', async () => {
    renderRecorder({ policy: { onPause: 'keeps_playing', undo: false, sound: 'member' }, start: [clip(1)] })
    await waitFor(() => expect(phase()).toBe('paused'))
    expect(screen.queryByTestId('reaction-undo')).toBeNull()
  })

  it('a reaction that holds ten pieces says so instead of resuming', async () => {
    renderRecorder({ start: Array.from({ length: 10 }, (_, i) => clip(i + 1)) })
    await waitFor(() => expect(phase()).toBe('paused'))
    fireEvent.click(screen.getByRole('button', { name: 'Resume recording' }))
    expect(screen.getByTestId('reaction-refusal').textContent).toBe('This reaction holds as much as it can. Tap Done to preview it.')
    expect(phase()).toBe('paused')
  })

  it('Close after recording asks "Discard this reaction?"; before recording it just closes', async () => {
    const onClose = vi.fn()
    renderRecorder({ onClose, start: [clip(1)] })
    await waitFor(() => expect(phase()).toBe('paused'))
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    const sheet = await screen.findByTestId('reaction-discard')
    expect(sheet.textContent).toContain('Discard this reaction?')
    expect(onClose).not.toHaveBeenCalled()
    fireEvent.click(within(sheet).getByTestId('reaction-discard-confirm'))
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    cleanup()
    const close2 = vi.fn()
    renderRecorder({ onClose: close2 })
    await waitFor(() => expect(phase()).toBe('ready'))
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(close2).toHaveBeenCalled()
  })

  it('leaving the screen releases the camera and stops recording', async () => {
    const view = renderRecorder()
    await waitFor(() => expect(phase()).toBe('ready'))
    fireEvent.click(screen.getByRole('button', { name: 'Start recording' }))
    view.unmount()
    expect(stream.tracks.every((x) => x.stopped)).toBe(true)
    expect(FakeRecorder.all[0].state).toBe('inactive')
  })
})

describe('Record a reaction: without take_sequencing', () => {
  it('one recording: the button starts and stops it, with no pause', async () => {
    const onDone = vi.fn()
    renderRecorder({ joining: false, onDone })
    await waitFor(() => expect(phase()).toBe('ready'))
    fireEvent.click(screen.getByRole('button', { name: 'Start recording' }))
    now += 3000
    fireEvent.click(screen.getByRole('button', { name: 'Stop recording' }))
    await waitFor(() => expect(onDone).toHaveBeenCalled())
    expect((onDone.mock.calls[0][0] as RecordedClip[]).map((c) => c.durationMs)).toEqual([3000])
  })

  it('a photo or text original has no play button of its own', async () => {
    renderRecorder({ original: textOriginal })
    await waitFor(() => expect(phase()).toBe('ready'))
    expect(screen.queryByTestId('reaction-pip-toggle')).toBeNull()
    expect(screen.getByRole('dialog', { name: "Record a reaction to Priya's post" })).toBeTruthy()
  })
})

describe('Camera access is off', () => {
  it('a refused camera opens the light help screen with the steps for the device, Try again and Upload (no Write: a reaction is a video)', async () => {
    getUserMedia.mockImplementation(async () => {
      throw Object.assign(new Error('no'), { name: 'NotAllowedError' })
    })
    const onUpload = vi.fn()
    renderRecorder({ onUpload })
    const help = await screen.findByTestId('camera-help')
    expect(help.dataset.problem).toBe('denied')
    expect(screen.getByRole('heading', { name: 'Camera access is off' })).toBeTruthy()
    expect(help.className).toContain('bg-surface-page')
    fireEvent.click(screen.getByRole('button', { name: /Upload instead/ }))
    expect(onUpload).toHaveBeenCalled()
    expect(screen.queryByRole('button', { name: /Write/ })).toBeNull()
    expect(screen.queryByTestId('camera-help-write')).toBeNull()
    getUserMedia.mockImplementation(async () => stream)
    fireEvent.click(screen.getByRole('button', { name: /Try again/ }))
    await waitFor(() => expect(phase()).toBe('ready'))
  })

  it('a refused microphone is named as such', async () => {
    getUserMedia.mockImplementation(async (c: { audio: boolean }) => {
      if (c.audio) throw Object.assign(new Error('no'), { name: 'NotAllowedError' })
      return stream
    })
    renderRecorder()
    expect(await screen.findByRole('heading', { name: 'The microphone is off' })).toBeTruthy()
  })

  it('shows the member’s own phone first, the other one a tab away, as a numbered list', () => {
    render(<CameraHelp problem="denied" device="android" onRetry={vi.fn()} onClose={vi.fn()} />)
    const tabs = screen.getAllByRole('tab')
    expect(tabs.map((t) => t.textContent)).toEqual(['Android (Chrome)', 'iPhone (Safari)'])
    expect(screen.getByTestId('camera-help-steps').tagName).toBe('OL')
    expect(screen.getByTestId('camera-help-steps').dataset.device).toBe('android')
    fireEvent.click(tabs[1])
    expect(screen.getByTestId('camera-help-steps').dataset.device).toBe('iphone')
    expect(screen.queryByTestId('camera-help-upload')).toBeNull()
  })

  it('a camera in use by another app says so', () => {
    render(<CameraHelp problem="in_use" device="iphone" onRetry={vi.fn()} onClose={vi.fn()} />)
    expect(screen.getByRole('heading', { name: 'Your camera is in use by another app' })).toBeTruthy()
    expect(screen.queryByRole('tab')).toBeNull()
  })
})

describe('groupSegments', () => {
  it('adds up the pieces of each segment for the paused bar', () => {
    expect(groupSegments([clip(1, 1000), clip(1, 2000), clip(2, 500)])).toEqual([3000, 500])
  })
})

describe('Record a reaction: nothing overlaps, nothing below the fold (Dec 16)', () => {
  it('paused: Undo last segment is on the segments line, on one line, away from Resume; Done stays beside Resume', async () => {
    renderRecorder()
    await waitFor(() => expect(phase()).toBe('ready'))
    fireEvent.click(screen.getByRole('button', { name: 'Start recording' }))
    now += 4000
    fireEvent.click(screen.getByRole('button', { name: 'Pause recording' }))
    await waitFor(() => expect(phase()).toBe('paused'))
    const undo = screen.getByRole('button', { name: 'Undo last segment' })
    expect(within(screen.getByTestId('reaction-segments')).getByRole('button', { name: 'Undo last segment' })).toBe(undo)
    // Never wraps, never squeezed: the segment bar gives way instead.
    expect(undo.className).toContain('whitespace-nowrap')
    expect(undo.className).toContain('shrink-0')
    expect(undo.className).toContain('min-h-12')
    // The row with the 88 px button holds Resume and Done only.
    const row = screen.getByTestId('reaction-controls')
    expect(within(row).queryByRole('button', { name: 'Undo last segment' })).toBeNull()
    expect(within(row).getByRole('button', { name: 'Resume recording' })).toBeTruthy()
    expect(within(row).getByRole('button', { name: 'Done, preview your reaction' })).toBeTruthy()
    // The whole screen is one fixed, full-height layer that never scrolls.
    expect(recorder().className).toContain('fixed')
    expect(recorder().className).toContain('h-dvh')
    expect(recorder().className).toContain('overflow-hidden')
  })

  it('the original in a bottom corner sits just above the bottom controls, however tall they are', async () => {
    renderRecorder()
    await waitFor(() => expect(phase()).toBe('ready'))
    const moveTo = (name: string) => {
      fireEvent.click(screen.getByRole('button', { name: "Move Priya's video" }))
      fireEvent.click(within(screen.getByRole('menu')).getByRole('menuitem', { name }))
    }
    moveTo('Move to bottom left')
    // Before it can be measured: the least height (172 px) less its 40 px fade, plus a 12 px gap.
    expect(screen.getByTestId('reaction-pip').style.marginBottom).toBe('144px')
    // Paused, the bottom grows (segments, Undo, the hint): the original moves up with it.
    Object.defineProperty(screen.getByTestId('reaction-bottom'), 'offsetHeight', { value: 300, configurable: true })
    fireEvent.click(screen.getByRole('button', { name: 'Start recording' }))
    now += 2000
    fireEvent.click(screen.getByRole('button', { name: 'Pause recording' }))
    await waitFor(() => expect(phase()).toBe('paused'))
    expect(screen.getByTestId('reaction-pip').style.marginBottom).toBe('272px')
    // In a top corner it keeps clear of the top bar instead.
    moveTo('Move to top left')
    expect(screen.getByTestId('reaction-pip').style.marginBottom).toBe('')
    expect(screen.getByTestId('reaction-pip').className).toContain('mt-[calc(64px+env(safe-area-inset-top))]')
  })
})
