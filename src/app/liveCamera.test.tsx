// @vitest-environment jsdom
// SP-PRODUCT-004 (founder decision, Dec 14): the shared live camera behind Create Post's Camera button and Add Your
// Take. Fake stream and recorder: these prove the logic, not real devices (iPhone and Android checks are acceptance).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { FullScreenCamera, LiveCamera } from './liveCamera'
import { MAX_SECONDS } from './videoPrep'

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
let cameras: { kind: string }[] = []
const getUserMedia = vi.fn()
beforeEach(() => {
  stream = new FakeStream()
  getUserMedia.mockReset()
  cameras = [{ kind: 'videoinput' }, { kind: 'videoinput' }, { kind: 'audioinput' }]
  getUserMedia.mockImplementation(async () => stream)
  Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia, enumerateDevices: async () => cameras }, configurable: true })
  vi.stubGlobal('MediaRecorder', FakeRecorder)
  HTMLMediaElement.prototype.play = vi.fn(async () => undefined) as unknown as HTMLMediaElement['play']
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const camera = (props: Partial<Parameters<typeof LiveCamera>[0]> = {}) =>
  render(<LiveCamera photos videos facing="environment" onFile={vi.fn()} onClose={vi.fn()} name="post" {...props} />)

describe('LiveCamera', () => {
  it('a post opens the rear camera for a photo, unmirrored, without the microphone', async () => {
    camera()
    await screen.findByTestId('capture-snap')
    expect(getUserMedia).toHaveBeenCalledWith({ video: { facingMode: { ideal: 'environment' } }, audio: false })
    expect(screen.getByTestId('live-camera').dataset.facing).toBe('environment')
    expect(screen.getByTestId('capture-preview').className).not.toContain('-scale-x-100')
    expect(screen.getByTestId('capture-mode-photo').getAttribute('aria-checked')).toBe('true')
  })

  it('switches between the front and rear cameras where the device has both, and the front view is mirrored', async () => {
    camera()
    await screen.findByTestId('capture-snap')
    const sw = await screen.findByTestId('capture-switch')
    expect(sw.getAttribute('aria-label')).toBe('Switch to the front camera')
    const before = stream
    fireEvent.click(sw)
    await waitFor(() => expect(screen.getByTestId('live-camera').dataset.facing).toBe('user'))
    expect(getUserMedia).toHaveBeenLastCalledWith({ video: { facingMode: { ideal: 'user' } }, audio: false })
    expect(before.tracks.every((t) => t.stopped)).toBe(true)
    await screen.findByTestId('capture-snap')
    expect(screen.getByTestId('capture-preview').className).toContain('-scale-x-100')
    expect(screen.getByTestId('capture-switch').getAttribute('aria-label')).toBe('Switch to the rear camera')
  })

  it('offers no switch on a device with one camera', async () => {
    cameras = [{ kind: 'videoinput' }]
    camera()
    await screen.findByTestId('capture-snap')
    await new Promise((r) => setTimeout(r, 0))
    expect(screen.queryByTestId('capture-switch')).toBeNull()
  })

  it('Video mode asks for the microphone too; mode and camera are locked while recording', async () => {
    camera()
    await screen.findByTestId('capture-snap')
    fireEvent.click(screen.getByTestId('capture-mode-video'))
    fireEvent.click(await screen.findByTestId('capture-start'))
    expect(getUserMedia).toHaveBeenLastCalledWith({ video: { facingMode: { ideal: 'environment' } }, audio: true })
    expect((screen.getByTestId('capture-mode-photo') as HTMLButtonElement).disabled).toBe(true)
    expect((screen.getByTestId('capture-switch') as HTMLButtonElement).disabled).toBe(true)
    expect(screen.getByTestId('live-camera').dataset.phase).toBe('recording')
  })

  it('tells a refused microphone apart from a refused camera, and offers Photo', async () => {
    getUserMedia.mockImplementation(async (c: { audio: boolean }) => {
      if (c.audio) throw Object.assign(new Error('no'), { name: 'NotAllowedError' })
      return stream
    })
    camera({ startKind: 'video' })
    const p = await screen.findByTestId('capture-problem')
    expect(p.dataset.problem).toBe('mic_denied')
    expect(p.textContent).toContain('switch to Photo')
    fireEvent.click(screen.getByTestId('capture-mode-photo'))
    expect(await screen.findByTestId('capture-snap')).toBeTruthy()
  })

  it('explains a camera in use, an insecure page and a browser that cannot record, and offers Try again where it can help', async () => {
    getUserMedia.mockRejectedValueOnce(Object.assign(new Error('busy'), { name: 'NotReadableError' }))
    camera()
    expect((await screen.findByTestId('capture-problem')).dataset.problem).toBe('in_use')
    fireEvent.click(screen.getByTestId('capture-try-again'))
    expect(await screen.findByTestId('capture-snap')).toBeTruthy()
    cleanup()
    vi.stubGlobal('isSecureContext', false)
    camera()
    expect((await screen.findByTestId('capture-problem')).dataset.problem).toBe('insecure')
    expect(screen.queryByTestId('capture-try-again')).toBeNull()
    expect(getUserMedia).toHaveBeenCalledTimes(2)
    cleanup()
    vi.unstubAllGlobals()
    vi.stubGlobal('MediaRecorder', class { static isTypeSupported = () => false })
    camera({ startKind: 'video' })
    fireEvent.click(await screen.findByTestId('capture-start'))
    expect((await screen.findByTestId('capture-problem')).dataset.problem).toBe('no_recording')
  })

  it('a vaguely reported refusal is still explained as a refusal (the browser is asked for the permission state)', async () => {
    getUserMedia.mockRejectedValue(Object.assign(new Error('Not supported'), { name: 'NotSupportedError' }))
    const query = vi.fn(async ({ name }: { name: string }) => ({ state: name === 'camera' ? 'denied' : 'prompt' }))
    Object.defineProperty(navigator, 'permissions', { value: { query }, configurable: true })
    camera()
    expect((await screen.findByTestId('capture-problem')).dataset.problem).toBe('denied')
    cleanup()
    query.mockImplementation(async ({ name }: { name: string }) => ({ state: name === 'microphone' ? 'denied' : 'granted' }))
    camera({ startKind: 'video' })
    expect((await screen.findByTestId('capture-problem')).dataset.problem).toBe('mic_denied')
    cleanup()
    query.mockImplementation(async () => ({ state: 'prompt' }))
    camera()
    expect((await screen.findByTestId('capture-problem')).dataset.problem).toBe('failed')
    Object.defineProperty(navigator, 'permissions', { value: undefined, configurable: true })
  })

  it('Cancel releases the camera and closes; Discard after a recording hands nothing over', async () => {
    const onFile = vi.fn()
    const onClose = vi.fn()
    camera({ startKind: 'video', onFile, onClose })
    fireEvent.click(await screen.findByTestId('capture-start'))
    fireEvent.click(screen.getByTestId('capture-stop'))
    await screen.findByTestId('capture-review-video')
    fireEvent.click(screen.getByTestId('capture-cancel'))
    expect(onFile).not.toHaveBeenCalled()
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(stream.tracks.every((t) => t.stopped)).toBe(true)
  })
})

describe('SP-PRODUCT-007F: the full-screen camera on Create', () => {
  const full = (props: Partial<Parameters<typeof FullScreenCamera>[0]> = {}) => {
    const p = { onFile: vi.fn(), onClose: vi.fn(), onLibrary: vi.fn() }
    render(<FullScreenCamera photos videos facing="environment" name="post" {...p} {...props} />)
    return p
  }
  let canvas: { restore: () => void }
  beforeEach(() => {
    const ctx = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => ({ drawImage() {} })) as unknown as HTMLCanvasElement['getContext'])
    const blob = vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (cb: BlobCallback) {
      cb(new Blob(['jpeg'], { type: 'image/jpeg' }))
    })
    canvas = { restore: () => (ctx.mockRestore(), blob.mockRestore()) }
  })
  afterEach(() => canvas.restore())

  it('is a labelled modal layer over the whole page (outside the page itself), focused as it opens, with every control at once', async () => {
    full()
    const layer = screen.getByRole('dialog', { name: 'Camera, photo' })
    expect(layer.getAttribute('aria-modal')).toBe('true')
    expect(layer.parentElement).toBe(document.body)
    expect(layer.className).toContain('fixed')
    expect(layer.className).toContain('inset-0')
    expect(document.activeElement).toBe(layer)
    await within(layer).findByRole('button', { name: 'Take photo' })
    expect(within(layer).getByRole('button', { name: 'Close camera' })).toBeTruthy()
    expect(within(layer).getByRole('group', { name: 'What to make' })).toBeTruthy()
    // Quick Picks (Dec 23): Photo and Video only; there is no text post choice any more.
    expect(['photo', 'video'].map((m) => within(layer).getByTestId(`capture-mode-${m}`).textContent)).toEqual(['Photo', 'Video'])
    expect(within(layer).queryByTestId('capture-mode-text')).toBeNull()
    expect(within(layer).queryByText(/text post/i)).toBeNull()
    expect(within(layer).getByTestId('capture-library').textContent).toContain('choose a photo or video you already have')
    expect(await within(layer).findByRole('button', { name: 'Switch to the front camera' })).toBeTruthy()
    // No duration choice and no review step of its own.
    expect(within(layer).queryByRole('radiogroup')).toBeNull()
    expect(within(layer).queryByTestId('capture-use')).toBeNull()
  })

  it('hands the photo over the moment it is taken, the camera already released', async () => {
    const p = full()
    fireEvent.click(await screen.findByRole('button', { name: 'Take photo' }))
    await waitFor(() => expect(p.onFile).toHaveBeenCalledTimes(1))
    const file = p.onFile.mock.calls[0][0] as File
    expect(file.name).toBe('post-photo.jpg')
    expect(file.type).toBe('image/jpeg')
    expect(p.onFile.mock.calls[0][1]).toBeUndefined()
    expect(stream.tracks.every((t) => t.stopped)).toBe(true)
    expect(p.onClose).not.toHaveBeenCalled()
  })

  it('records with the microphone, shows the time against the limit, stops at the limit by itself and hands the recording over with its length', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      const p = full({ startKind: 'video' })
      expect(getUserMedia).toHaveBeenCalledWith({ video: { facingMode: { ideal: 'environment' } }, audio: true })
      const limit = `${Math.floor(MAX_SECONDS / 60)}:${String(MAX_SECONDS % 60).padStart(2, '0')}`
      expect((await screen.findByTestId('capture-timer')).textContent).toBe(`Up to ${limit}`)
      fireEvent.click(screen.getByRole('button', { name: 'Start recording' }))
      expect(screen.getByTestId('capture-timer').textContent).toBe(`0:00 / ${limit}`)
      expect((screen.getByTestId('capture-mode-photo') as HTMLButtonElement).disabled).toBe(true)
      expect((screen.getByTestId('capture-switch') as HTMLButtonElement).disabled).toBe(true)
      expect(screen.queryByTestId('capture-library')).toBeNull()
      expect(screen.getByRole('button', { name: 'Stop recording' })).toBeTruthy()
      await act(async () => {
        vi.advanceTimersByTime((MAX_SECONDS + 1) * 1000)
      })
      expect(p.onFile).toHaveBeenCalledTimes(1)
      const [file, meta] = p.onFile.mock.calls[0] as [File, { durationMs: number }]
      expect(file.name).toBe('post-video.webm')
      expect(meta.durationMs).toBeGreaterThanOrEqual(MAX_SECONDS * 1000)
      expect(stream.tracks.every((t) => t.stopped)).toBe(true)
    } finally {
      vi.useRealTimers()
    }
  })

  it('SP-PRODUCT-007: with the 15-minute limit, it says so, keeps recording past 5:00 and at 14:59, and stops at 15:00', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      const p = full({ startKind: 'video', maxSeconds: 900 })
      expect((await screen.findByTestId('capture-timer')).textContent).toBe('Up to 15:00')
      fireEvent.click(screen.getByRole('button', { name: 'Start recording' }))
      expect(screen.getByTestId('capture-timer').textContent).toBe('0:00 / 15:00')
      await act(async () => {
        vi.advanceTimersByTime(301 * 1000)
      })
      expect(p.onFile).not.toHaveBeenCalled()
      await act(async () => {
        vi.advanceTimersByTime((899 - 301) * 1000)
      })
      expect(screen.getByTestId('capture-timer').textContent).toBe('14:59 / 15:00')
      expect(p.onFile).not.toHaveBeenCalled()
      await act(async () => {
        vi.advanceTimersByTime(1500)
      })
      expect(p.onFile).toHaveBeenCalledTimes(1)
      const [, meta] = p.onFile.mock.calls[0] as [File, { durationMs: number }]
      expect(meta.durationMs).toBeGreaterThanOrEqual(900 * 1000)
      expect(meta.durationMs).toBeLessThan(902 * 1000)
    } finally {
      vi.useRealTimers()
    }
  })

  it('Close and Escape release the camera and close; Escape while recording hands nothing over', async () => {
    const p = full({ startKind: 'video' })
    fireEvent.click(await screen.findByRole('button', { name: 'Start recording' }))
    fireEvent.keyDown(screen.getByRole('button', { name: 'Stop recording' }), { key: 'Escape' })
    expect(p.onClose).toHaveBeenCalledTimes(1)
    expect(p.onFile).not.toHaveBeenCalled()
    expect(stream.tracks.every((t) => t.stopped)).toBe(true)
    cleanup()
    stream = new FakeStream()
    const q = full()
    fireEvent.click(await screen.findByRole('button', { name: 'Close camera' }))
    expect(q.onClose).toHaveBeenCalledTimes(1)
    expect(stream.tracks.every((t) => t.stopped)).toBe(true)
  })

  it('keeps Tab inside the layer', async () => {
    full()
    const layer = screen.getByRole('dialog')
    const close = within(layer).getByRole('button', { name: 'Close camera' })
    await within(layer).findByRole('button', { name: 'Switch to the front camera' })
    const flip = within(layer).getByRole('button', { name: 'Switch to the front camera' })
    flip.focus()
    fireEvent.keyDown(flip, { key: 'Tab' })
    expect(document.activeElement).toBe(close)
    fireEvent.keyDown(close, { key: 'Tab', shiftKey: true })
    expect(document.activeElement).toBe(flip)
  })

  it('Library is the member own tap: the camera is released first; nothing is opened by itself', async () => {
    const p = full()
    await screen.findByRole('button', { name: 'Take photo' })
    expect(p.onLibrary).not.toHaveBeenCalled()
    fireEvent.click(screen.getByTestId('capture-library'))
    expect(stream.tracks.every((t) => t.stopped)).toBe(true)
    expect(p.onLibrary).toHaveBeenCalledTimes(1)
  })

  it('opened by the tap on Create: a camera that can\u2019t be used as it opens is handed back once, so Create can show its choices', async () => {
    getUserMedia.mockRejectedValueOnce(Object.assign(new Error('no'), { name: 'NotAllowedError' }))
    const onUnavailable = vi.fn()
    full({ onUnavailable })
    await waitFor(() => expect(onUnavailable).toHaveBeenCalledTimes(1))
    expect(onUnavailable).toHaveBeenCalledWith('denied')
    await new Promise((r) => setTimeout(r, 30))
    expect(onUnavailable).toHaveBeenCalledTimes(1)
    cleanup()
    // A camera that opens is never handed back, even if a later switch fails: that is explained in the camera itself.
    const onUnavailable2 = vi.fn()
    full({ onUnavailable: onUnavailable2 })
    await screen.findByRole('button', { name: 'Take photo' })
    getUserMedia.mockRejectedValueOnce(Object.assign(new Error('no'), { name: 'NotAllowedError' }))
    fireEvent.click(screen.getByTestId('capture-mode-video'))
    expect(await screen.findByTestId('capture-problem')).toBeTruthy()
    expect(onUnavailable2).not.toHaveBeenCalled()
  })

  it('a refused camera: the steps for this device, Try again and Choose from library (no text post); a refused microphone offers Photo', async () => {
    getUserMedia.mockRejectedValue(Object.assign(new Error('no'), { name: 'NotAllowedError' }))
    const p = full()
    const panel = await screen.findByTestId('capture-permission')
    expect(panel.dataset.state).toBe('refused')
    expect(screen.getByTestId('capture-problem').dataset.problem).toBe('denied')
    expect(within(panel).getByRole('heading', { name: "We couldn't access your camera." })).toBeTruthy()
    expect(screen.getByTestId('capture-problem').textContent).toBe('Check your camera permissions or choose another way to post.')
    expect(within(panel).getByTestId('capture-enable-steps')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Take photo' })).toBeNull()
    expect(p.onLibrary).not.toHaveBeenCalled()
    // The choices sit at the bottom, in reach, under the steps (which may scroll on a small screen).
    const actions = screen.getByTestId('capture-problem-actions')
    expect(panel.compareDocumentPosition(actions) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(screen.queryByTestId('capture-library')).toBeNull()
    fireEvent.click(within(actions).getByRole('button', { name: /Choose from library/ }))
    expect(p.onLibrary).toHaveBeenCalledTimes(1)
    expect(within(actions).queryByRole('button', { name: /text post/ })).toBeNull()
    getUserMedia.mockReset()
    getUserMedia.mockImplementation(async () => stream)
    fireEvent.click(within(actions).getByRole('button', { name: /Try again/ }))
    expect(await screen.findByRole('button', { name: 'Take photo' })).toBeTruthy()
    cleanup()
    getUserMedia.mockImplementation(async (c: { audio: boolean }) => {
      if (c.audio) throw Object.assign(new Error('no'), { name: 'NotAllowedError' })
      return stream
    })
    full({ startKind: 'video' })
    expect((await screen.findByTestId('capture-problem')).dataset.problem).toBe('mic_denied')
    fireEvent.click(screen.getByRole('button', { name: /Switch to Photo/ }))
    expect(await screen.findByRole('button', { name: 'Take photo' })).toBeTruthy()
  })

  it('no camera on the device: no Try again, the library is offered first, and no text post', async () => {
    getUserMedia.mockRejectedValue(Object.assign(new Error('none'), { name: 'NotFoundError' }))
    full()
    const panel = await screen.findByTestId('capture-permission')
    expect(panel.dataset.state).toBe('unavailable')
    const actions = screen.getByTestId('capture-problem-actions')
    expect(within(actions).queryByRole('button', { name: /Try again/ })).toBeNull()
    expect(within(actions).getByRole('button', { name: /Choose from library/ }).className).toContain('bg-on-media')
    expect(within(actions).queryByRole('button', { name: /text post/ })).toBeNull()
  })
})

describe('SP-PRODUCT-004: re-enabling the camera, by device', () => {
  it('tells iPhone, Android and desktop apart, and names the microphone only for video', async () => {
    const { deviceOf, enableSteps } = await import('./liveCamera')
    expect(deviceOf('Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X)')).toBe('iphone')
    expect(deviceOf('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 5)).toBe('iphone') // iPad in desktop mode
    expect(deviceOf('Mozilla/5.0 (Linux; Android 15; Pixel 9) Chrome/131.0 Mobile')).toBe('android')
    expect(deviceOf('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0')).toBe('desktop')
    expect(enableSteps('android', false).join(' ')).toContain('Tap Permissions and turn on Camera.')
    expect(enableSteps('android', true).join(' ')).toContain('Camera and Microphone')
    expect(enableSteps('iphone', false)[0]).toContain('aA')
    expect(enableSteps('desktop', false).join(' ')).not.toContain('Tap')
  })
})
