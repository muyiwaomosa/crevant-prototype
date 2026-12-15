// @vitest-environment jsdom
// SP-PRODUCT-004 (founder decision, Dec 14): the shared live camera behind Create Post's Camera button and Add Your
// Take. Fake stream and recorder: these prove the logic, not real devices (iPhone and Android checks are acceptance).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { LiveCamera } from './liveCamera'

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
