// @vitest-environment jsdom
// SP-PRODUCT-004 3.2 (take_capture). Real cameras can't run in CI: these use a fake stream and recorder, so they prove
// the logic (permissions, formats, hand-off to the composer, releasing the camera), not real device behaviour.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { ReactionOriginal } from './api'
import { TakeCapture, recordingType } from './takeCapture'

const original: ReactionOriginal = {
  id: 'o1',
  author: { id: 'g1', username: 'grace', displayName: 'Grace Ade' },
  body: 'The original',
  createdAt: '2026-12-12T10:00:00Z',
  media: null,
}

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
  static supported = ['video/webm;codecs=vp9,opus', 'video/webm']
  static isTypeSupported = (t: string) => FakeRecorder.supported.includes(t)
  static last: FakeRecorder | null = null
  state: 'inactive' | 'recording' = 'inactive'
  ondataavailable: ((e: { data: Blob }) => void) | null = null
  onstop: (() => void) | null = null
  onerror: (() => void) | null = null
  constructor(
    public stream: FakeStream,
    public options: { mimeType: string },
  ) {
    FakeRecorder.last = this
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
const getUserMedia = vi.fn()
beforeEach(() => {
  stream = new FakeStream()
  getUserMedia.mockReset()
  getUserMedia.mockImplementation(async () => stream)
  Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia }, configurable: true })
  vi.stubGlobal('MediaRecorder', FakeRecorder)
  HTMLMediaElement.prototype.play = vi.fn(async () => undefined) as unknown as HTMLMediaElement['play']
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('SP-PRODUCT-004 3.2: recording format', () => {
  it('prefers MP4, falls back to WebM, and offers nothing when the browser records neither', () => {
    expect(recordingType((t) => t === 'video/mp4' || t === 'video/webm')).toEqual({ mime: 'video/mp4', ext: 'mp4' })
    expect(recordingType((t) => t === 'video/webm')).toEqual({ mime: 'video/webm', ext: 'webm' })
    expect(recordingType(() => false)).toBeNull()
    expect(
      recordingType(() => {
        throw new Error('nope')
      }),
    ).toBeNull()
  })
})

describe('SP-PRODUCT-004 3.2: recording a take', () => {
  it('records a video with sound from the front camera, shows it for review, and hands the composer an ordinary file only on Use', async () => {
    const onFile = vi.fn()
    render(<TakeCapture original={original} photos videos onFile={onFile} />)
    fireEvent.click(screen.getByTestId('capture-open-video'))
    fireEvent.click(await screen.findByTestId('capture-start'))
    expect(getUserMedia).toHaveBeenCalledWith({ video: { facingMode: { ideal: 'user' } }, audio: true })
    expect(screen.getByTestId('live-camera').dataset.facing).toBe('user')
    expect(FakeRecorder.last?.options.mimeType).toBe('video/webm;codecs=vp9,opus')
    expect((await screen.findByTestId('capture-timer')).textContent).toContain('/ 5:00')
    fireEvent.click(screen.getByTestId('capture-stop'))
    // Review first: nothing handed over, and the camera already released.
    expect(await screen.findByTestId('capture-review-video')).toBeTruthy()
    expect(onFile).not.toHaveBeenCalled()
    expect(stream.tracks.every((t) => t.stopped)).toBe(true)
    fireEvent.click(screen.getByTestId('capture-use'))
    expect(onFile).toHaveBeenCalledTimes(1)
    const file = onFile.mock.calls[0][0] as File
    expect(file.name).toBe('take-video.webm')
    expect(file.type).toBe('video/webm')
    expect(onFile.mock.calls[0][1]?.durationMs).toBeGreaterThan(0)
    // Back to the two buttons.
    expect(screen.getByTestId('capture-open-video')).toBeTruthy()
  })

  it('takes a photo as a JPEG without asking for the microphone; Retake reopens the camera and hands nothing over', async () => {
    const onFile = vi.fn()
    const draw = vi.fn()
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage: draw } as unknown as CanvasRenderingContext2D)
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((cb) => cb(new Blob(['jpeg'], { type: 'image/jpeg' })))
    render(<TakeCapture original={original} photos videos onFile={onFile} />)
    fireEvent.click(screen.getByTestId('capture-open-photo'))
    fireEvent.click(await screen.findByTestId('capture-snap'))
    expect(getUserMedia).toHaveBeenCalledWith({ video: { facingMode: { ideal: 'user' } }, audio: false })
    expect(await screen.findByTestId('capture-review-photo')).toBeTruthy()
    fireEvent.click(screen.getByTestId('capture-retake'))
    fireEvent.click(await screen.findByTestId('capture-snap'))
    expect(getUserMedia).toHaveBeenCalledTimes(2)
    expect(onFile).not.toHaveBeenCalled()
    fireEvent.click(await screen.findByTestId('capture-use'))
    expect((onFile.mock.calls[0][0] as File).type).toBe('image/jpeg')
    expect(draw).toHaveBeenCalled()
    expect(stream.tracks.every((t) => t.stopped)).toBe(true)
  })

  it('says plainly when camera access is refused or there is no camera, and never opens the library itself', async () => {
    getUserMedia.mockRejectedValueOnce(Object.assign(new Error('no'), { name: 'NotAllowedError' }))
    getUserMedia.mockRejectedValueOnce(Object.assign(new Error('no'), { name: 'NotAllowedError' }))
    const click = vi.spyOn(HTMLInputElement.prototype, 'click')
    render(<TakeCapture original={original} photos videos onFile={vi.fn()} />)
    fireEvent.click(screen.getByTestId('capture-open-video'))
    const p = await screen.findByTestId('capture-problem')
    expect(p.dataset.problem).toBe('denied')
    expect(p.textContent).toContain('choose it from your library instead')
    expect(click).not.toHaveBeenCalled()
    cleanup()
    Object.defineProperty(navigator, 'mediaDevices', { value: undefined, configurable: true })
    render(<TakeCapture original={original} photos videos onFile={vi.fn()} />)
    fireEvent.click(screen.getByTestId('capture-open-photo'))
    expect((await screen.findByTestId('capture-problem')).dataset.problem).toBe('no_camera')
    expect(click).not.toHaveBeenCalled()
  })

  it('cancelling releases the camera and hands nothing over; with no media allowed, nothing is offered', async () => {
    const onFile = vi.fn()
    render(<TakeCapture original={original} photos={false} videos onFile={onFile} />)
    expect(screen.queryByTestId('capture-open-photo')).toBeNull()
    fireEvent.click(screen.getByTestId('capture-open-video'))
    fireEvent.click(await screen.findByTestId('capture-start'))
    fireEvent.click(screen.getByTestId('capture-cancel'))
    expect(onFile).not.toHaveBeenCalled()
    expect(stream.tracks.every((t) => t.stopped)).toBe(true)
    cleanup()
    const { container } = render(<TakeCapture original={original} photos={false} videos={false} onFile={onFile} />)
    expect(container.innerHTML).toBe('')
  })
})
