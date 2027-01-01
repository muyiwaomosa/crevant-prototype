// @vitest-environment jsdom
// Test ads in videos, over the real player: before a video the member chose, at its breaks, skippable after 5 seconds, back to the
// same moment, and never in the way when something goes wrong.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { AppApi, Post, VideoAdPlan } from '../api'
import { AppApiProvider } from '../AppApiContext'
import { clearSessionCaches } from '../sessionCaches'
import { PostVideo, VideoProvider } from '../video'
import { AD_WAIT_MS } from './videoAds'

const f = vi.hoisted(() => ({ on: true, preview: 'off' as 'on' | 'off' | 'wait', autoplay: false }))
vi.mock('../../auth/AuthProvider', () => ({ useAuth: () => ({}) }))
vi.mock('../onboarding', async (real) => ({ ...(await real<object>()), useFeaturesState: () => ({ adTestVideo: f.on, videoAutoplay: f.autoplay }) }))
vi.mock('./testAdPreview', () => ({ useAdPreview: () => ({ state: f.preview, founder: f.preview === 'on', set: () => {} }) }))

const ad = (id: string) => ({ id, name: 'pesa', line: 'Send money home.', button: 'Visit pesa.co', image: 'a.webp', alt: 'A man on a street', url: 'https://www.pesa.co/', video: `https://files.test/${id}.mp4` })
const post = (over: Partial<Post> = {}, minutes = 9): Post =>
  ({ id: 'p1', author: { id: 'a1', username: 'mia', displayName: 'Mia' }, body: 'Hi', createdAt: new Date().toISOString(), likeCount: 0, commentCount: 0, likedByMe: false, isMine: false, media: { kind: 'video', width: 1280, height: 720, durationMs: minutes * 60_000, description: null }, ...over }) as unknown as Post

let log: string[] = []
let plan: () => Promise<VideoAdPlan | null>
const api = () =>
  new Proxy(
    {
      videoStatus: async () => null,
      videoLinks: async (ids: string[]) => Object.fromEntries(ids.map((id) => [id, { src: `https://files.test/${id}.mp4`, poster: 'https://files.test/p.jpg' }])),
      adVideo: vi.fn((_post: string, _preview: boolean) => plan()),
      adVideoShown: vi.fn(async (_id: string, p: string, a: string, spot: number) => void log.push(`shown ${p} ${a} ${spot}`)),
      adVideoMark: vi.fn(async (_id: string, what: string, s?: number) => void log.push(s === undefined ? what : `${what} ${s}`)),
    } as Record<string, unknown>,
    // Not a promise: `open` hands it back.
    { get: (t, k: string) => (k in t ? t[k] : k === 'then' ? undefined : async () => null) },
  ) as unknown as AppApi

const playing = new WeakMap<HTMLMediaElement, boolean>()
beforeEach(() => {
  clearSessionCaches()
  log = []
  Object.assign(f, { on: true, preview: 'off', autoplay: false })
  plan = async () => ({ spots: [0, 4], ads: [ad('pesa_family'), ad('pesa_send_home')] })
  vi.spyOn(HTMLMediaElement.prototype, 'paused', 'get').mockImplementation(function (this: HTMLMediaElement) { return !playing.get(this) })
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(async function (this: HTMLMediaElement) {
    if (playing.get(this)) return
    playing.set(this, true)
    fireEvent.play(this)
    fireEvent.playing(this)
  })
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(function (this: HTMLMediaElement) {
    if (!playing.get(this)) return
    playing.set(this, false)
    fireEvent.pause(this)
  })
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

const main = () => screen.getByTestId('post-video-player') as HTMLVideoElement
const adPlayer = () => screen.getByTestId('video-ad-player') as HTMLVideoElement
const to = (v: HTMLVideoElement, s: number) => {
  Object.defineProperty(v, 'currentTime', { value: s, writable: true, configurable: true })
  fireEvent.timeUpdate(v)
}
const press = () => act(async () => void (await main().play()))
async function open(p = post(), a = api()) {
  render(
    <AppApiProvider api={a}>
      <VideoProvider>
        <PostVideo post={p} />
      </VideoProvider>
    </AppApiProvider>,
  )
  await screen.findByTestId('post-video-player')
  await act(async () => {})
  return a
}

describe('before a video', () => {
  it('comes first, counts down to Skip, keeps its link, and the video carries on where it was', async () => {
    const a = await open()
    expect(a.adVideo).toHaveBeenCalledWith('p1', false)
    expect(screen.queryByTestId('video-ad')).toBeNull()
    to(main(), 42)
    await press()
    expect(playing.get(main())).toBe(false)
    expect(main().controls).toBe(false)
    expect(playing.get(adPlayer())).toBe(true)
    const link = screen.getByTestId('video-ad-link')
    expect([link.getAttribute('href'), link.getAttribute('target'), link.getAttribute('rel'), link.getAttribute('referrerpolicy')]).toEqual(['https://www.pesa.co/', '_blank', 'noopener noreferrer', 'no-referrer'])
    const skip = screen.getByTestId('video-ad-skip')
    expect(skip.textContent).toBe('Skip in 5')
    fireEvent.click(skip)
    expect(screen.getByTestId('video-ad')).toBeTruthy()
    act(() => to(adPlayer(), 2.4))
    expect(skip.textContent).toBe('Skip in 3')
    fireEvent.click(link)
    act(() => to(adPlayer(), 6))
    expect(skip.textContent).toBe('Skip ad')
    await act(async () => fireEvent.click(skip))
    expect(screen.queryByTestId('video-ad')).toBeNull()
    expect([playing.get(main()), main().currentTime, main().controls]).toEqual([true, 42, true])
    await waitFor(() => expect(log.map((l) => l.replace(/pesa_\w+/, 'ad'))).toEqual(['shown p1 ad 0', 'start', 'view', 'click', 'skip 6']))
    // Going on for 10 seconds counts once.
    for (let s = 42; s <= 60; s++) to(main(), s)
    await waitFor(() => expect(log.filter((l) => l === 'went_on')).toHaveLength(1))
    // Pausing and playing again never brings it back.
    act(() => main().pause())
    await press()
    expect(screen.queryByTestId('video-ad')).toBeNull()
  })
  it('watched to the end counts as finished', async () => {
    await open()
    await press()
    await act(async () => fireEvent.ended(adPlayer()))
    expect(playing.get(main())).toBe(true)
    await waitFor(() => expect(log).toContain('finish'))
  })
  it('is passed over when it fails, or takes too long', async () => {
    await open()
    await press()
    await act(async () => fireEvent.error(adPlayer()))
    expect([screen.queryByTestId('video-ad'), playing.get(main())]).toEqual([null, true])
    await waitFor(() => expect(log).toContain('fail'))
    cleanup()
    clearSessionCaches()
    await open()
    vi.useFakeTimers()
    vi.mocked(HTMLMediaElement.prototype.play).mockImplementation(async function (this: HTMLMediaElement) {
      if (this.dataset.testid === 'video-ad-player') return
      playing.set(this, true)
      fireEvent.play(this)
    })
    await press()
    expect(screen.getByTestId('video-ad')).toBeTruthy()
    await act(async () => vi.advanceTimersByTime(AD_WAIT_MS))
    expect([screen.queryByTestId('video-ad'), playing.get(main())]).toEqual([null, true])
  })
  it('never holds up a video while the answer isn’t there, or when there is none', async () => {
    for (const p of [() => new Promise<null>(() => {}), async () => null, () => Promise.reject(new Error('no'))]) {
      plan = p
      await open()
      await press()
      expect([screen.queryByTestId('video-ad'), playing.get(main())]).toEqual([null, true])
      cleanup()
      clearSessionCaches()
    }
  })
})

describe('during a video', () => {
  it('comes where playback reaches its minute, a different one, and not after a jump', async () => {
    await open()
    await press()
    const first = screen.getByTestId('video-ad').dataset.ad
    await act(async () => fireEvent.ended(adPlayer()))
    act(() => to(main(), 100))
    fireEvent.seeking(main())
    act(() => to(main(), 300))
    expect(screen.queryByTestId('video-ad')).toBeNull()
    Object.defineProperty(main(), 'currentTime', { value: 239.8, writable: true, configurable: true })
    fireEvent.seeking(main())
    await act(async () => to(main(), 240.05))
    expect(playing.get(main())).toBe(false)
    expect(screen.getByTestId('video-ad').dataset.ad).not.toBe(first)
    await act(async () => fireEvent.ended(adPlayer()))
    expect([playing.get(main()), main().currentTime]).toEqual([true, 240.05])
  })
})

describe('never', () => {
  it('asks for a short video, the member’s own, or while the switch is off', async () => {
    for (const [p, on] of [[post({}, 2.9), true], [post({ isMine: true }), true], [post(), false]] as const) {
      f.on = on
      const a = await open(p)
      await press()
      expect(a.adVideo).not.toHaveBeenCalled()
      expect(playing.get(main())).toBe(true)
      cleanup()
    }
  })
  it('comes while Home plays a video by itself; the sound turned on is the member’s choice', async () => {
    f.autoplay = true
    vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }))
    let see: ((e: Array<{ intersectionRatio: number }>) => void) | null = null
    vi.stubGlobal('IntersectionObserver', class { constructor(cb: never) { see ??= cb } observe() {} disconnect() {} })
    await open()
    await act(async () => see!([{ intersectionRatio: 1 }]))
    expect([playing.get(main()), screen.queryByTestId('video-ad')]).toEqual([true, null])
    await act(async () => void to(main(), 241))
    expect(screen.queryByTestId('video-ad')).toBeNull()
    main().muted = false
    await act(async () => void fireEvent.volumeChange(main()))
    expect(screen.queryByTestId('video-ad')).toBeTruthy()
    vi.unstubAllGlobals()
  })
})

it('hidden from the explanation: gone at once, and the other one takes its turns', async () => {
  await open()
  await press()
  const hidden = screen.getByTestId('video-ad').dataset.ad
  fireEvent.click(screen.getByRole('button', { name: 'Why am I seeing this?' }))
  expect(playing.get(adPlayer())).toBe(false)
  expect((await screen.findByTestId('video-ad-about')).textContent).toContain("isn't paying Splitpost")
  await act(async () => fireEvent.click(screen.getByRole('button', { name: /show me this one/ })))
  expect(playing.get(main())).toBe(true)
  await waitFor(() => expect(log).toContain('hide'))
  Object.defineProperty(main(), 'currentTime', { value: 239.8, writable: true, configurable: true })
  fireEvent.seeking(main())
  await act(async () => to(main(), 240.1))
  expect(screen.getByTestId('video-ad').dataset.ad).not.toBe(hidden)
})

it('the founder’s preview works while it is off, on their own video too, and counts nothing', async () => {
  Object.assign(f, { on: false, preview: 'on' })
  const a = await open(post({ isMine: true }))
  expect(a.adVideo).toHaveBeenCalledWith('p1', true)
  await press()
  await act(async () => fireEvent.ended(adPlayer()))
  expect(playing.get(main())).toBe(true)
  expect(log).toEqual([])
})

describe('where the ads are', () => {
  const marks = () => Array.from(screen.queryByTestId('video-ad-marks')?.querySelectorAll('[data-at]') ?? []).map((m) => [m.getAttribute('data-at'), (m as HTMLElement).style.left])
  const label = () => screen.queryByTestId('video-ad-soon')?.textContent ?? null
  const skipAd = async () => {
    act(() => to(adPlayer(), 6))
    await act(async () => fireEvent.click(screen.getByTestId('video-ad-skip')))
  }

  it('marks each ad still to come once the member plays it, says when paused, counts down, and drops a used one', async () => {
    plan = async () => ({ spots: [0, 3, 6], ads: [ad('pesa_family')] })
    await open(post({}, 12))
    expect(marks()).toEqual([])
    await press()
    expect(screen.queryByTestId('video-ad-marks')).toBeNull()
    await skipAd()
    act(() => to(main(), 10))
    expect(marks()).toEqual([['180', '25%'], ['360', '50%']])
    expect(label()).toBeNull()
    act(() => main().pause())
    expect(label()).toBe('Ads at 3:00 and 6:00')
    await press()
    act(() => to(main(), 176.2))
    expect(label()).toBe('Ad in 4')
    act(() => to(main(), 179.5))
    await act(async () => to(main(), 180.1))
    await skipAd()
    act(() => to(main(), 181))
    expect(marks()).toEqual([['360', '50%']])
  })

  it('shows them without sound too, once the member chose to play; never while Home plays it by itself', async () => {
    f.autoplay = true
    plan = async () => ({ spots: [0, 4], ads: [ad('pesa_family')] })
    await open()
    main().muted = true
    act(() => to(main(), 10))
    expect(screen.queryByTestId('video-ad-marks')).toBeNull()
    await press()
    await skipAd()
    act(() => to(main(), 11))
    expect(main().muted).toBe(true)
    expect(marks()).toHaveLength(1)
    act(() => main().pause())
    expect(label()).toBe('Ad at 4:00')
  })

  it('none on a video with no ads in it', async () => {
    plan = async () => ({ spots: [0], ads: [ad('pesa_family')] })
    await open()
    await press()
    await skipAd()
    act(() => to(main(), 10))
    expect(screen.queryByTestId('video-ad-marks')).toBeNull()
  })
})
