// @vitest-environment jsdom
// SP-PRODUCT-004 3.2 (take_capture). Real cameras can't run in CI: these use a fake stream and recorder, so they prove
// the logic (permissions, formats, hand-off to the composer, releasing the camera), not real device behaviour.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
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

  it('asks Chrome for H.264 (or WebM), never its bare MP4, which it records as VP9 that cannot be read back', () => {
    // Chromium 158's answers: a bare "video/mp4" records "video/mp4;codecs=vp9,opus" with level 0, which VideoDecoder refuses.
    const chromium = (t: string) =>
      ['video/mp4;codecs=avc1,opus', 'video/mp4;codecs=avc1', 'video/mp4;codecs=vp9,opus', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm'].includes(t)
    expect(recordingType(chromium)).toEqual({ mime: 'video/mp4;codecs=avc1,opus', ext: 'mp4' })
    // Safari: H.264 with AAC.
    expect(recordingType((t) => t === 'video/mp4;codecs=avc1,mp4a.40.2' || t === 'video/mp4')).toEqual({ mime: 'video/mp4;codecs=avc1,mp4a.40.2', ext: 'mp4' })
    // A browser without an H.264 recorder: WebM, not the bare MP4.
    expect(recordingType((t) => t === 'video/mp4' || t === 'video/webm;codecs=vp9,opus')).toEqual({ mime: 'video/webm;codecs=vp9,opus', ext: 'webm' })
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

describe('SP-PRODUCT-004: camera permission asked in the Capture tap', () => {
  it('asks for camera and microphone for video, synchronously in the tap, and the camera screen does not ask again', async () => {
    let answer: (s: FakeStream) => void = () => undefined
    getUserMedia.mockImplementationOnce(() => new Promise((r) => (answer = r)))
    render(<TakeCapture original={original} photos videos onFile={vi.fn()} />)
    fireEvent.click(screen.getByTestId('capture-open-video'))
    // Asked before anything else has rendered or awaited: the browser's own prompt can show straight away.
    expect(getUserMedia).toHaveBeenCalledTimes(1)
    expect(getUserMedia).toHaveBeenCalledWith({ video: { facingMode: { ideal: 'user' } }, audio: true })
    // While the prompt is up: a clean request screen, not an empty black frame.
    const panel = await screen.findByTestId('capture-permission')
    expect(panel.dataset.state).toBe('asking')
    expect(panel.textContent).toContain('Allow camera and microphone')
    expect(screen.getByTestId('capture-preview').className).toContain('hidden')
    answer(stream)
    // Allowed: the live camera opens at once.
    expect(await screen.findByTestId('capture-start')).toBeTruthy()
    expect(screen.queryByTestId('capture-permission')).toBeNull()
    expect(getUserMedia).toHaveBeenCalledTimes(1)
  })

  it('asks for the camera only for a photo', () => {
    render(<TakeCapture original={original} photos videos onFile={vi.fn()} />)
    fireEvent.click(screen.getByTestId('capture-open-photo'))
    expect(getUserMedia).toHaveBeenCalledTimes(1)
    expect(getUserMedia).toHaveBeenCalledWith({ video: { facingMode: { ideal: 'user' } }, audio: false })
  })

  it('after a refusal, shows how to turn access on for this device; Try again asks again and opens the camera once allowed', async () => {
    Object.defineProperty(navigator, 'userAgent', { value: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 Version/18.1 Mobile/15E148 Safari/604.1', configurable: true })
    getUserMedia.mockRejectedValueOnce(Object.assign(new Error('no'), { name: 'NotAllowedError' }))
    render(<TakeCapture original={original} photos videos onFile={vi.fn()} />)
    fireEvent.click(screen.getByTestId('capture-open-photo'))
    const panel = await screen.findByTestId('capture-permission')
    await waitFor(() => expect(panel.dataset.state).toBe('refused'))
    expect(panel.textContent).toContain('Camera access is off')
    const steps = screen.getByTestId('capture-enable-steps')
    expect(steps.dataset.device).toBe('iphone')
    expect(steps.textContent).toContain('Website Settings')
    expect(steps.textContent).toContain('Set Camera to Allow')
    fireEvent.click(screen.getByTestId('capture-try-again'))
    expect(await screen.findByTestId('capture-snap')).toBeTruthy()
    expect(getUserMedia).toHaveBeenCalledTimes(2)
  })
})
