// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render } from '@testing-library/react'
import type { AppApi, VideoPlayReport } from './api'
import { AppApiProvider } from './AppApiContext'
import { VideoMeasurement, addLoaded, markChosen, measureVideos, measured } from './videoMeasure'

const features = vi.hoisted(() => ({ on: true }))
vi.mock('../auth/AuthProvider', () => ({ useAuth: () => ({}) }))
vi.mock('./onboarding', () => ({ useFeaturesState: () => ({ videoMeasurement: features.on }) }))

const ranges = (...r: Array<[number, number]>) => ({ length: r.length, start: (i: number) => r[i][0], end: (i: number) => r[i][1] }) as TimeRanges

let clock = 0
let visible = 'visible'
let sent: VideoPlayReport[] = []
let stop = () => {}
/** A player that shows what the browser would say. */
function video(attrs: Record<string, string>, at = 0) {
  const v = document.createElement('video')
  for (const [k, x] of Object.entries(attrs)) v.setAttribute(k, x)
  let buffered = ranges()
  Object.defineProperty(v, 'buffered', { get: () => buffered })
  Object.defineProperty(v, 'seeking', { value: false, writable: true })
  document.body.append(v)
  v.currentTime = at
  return {
    v,
    load: (...r: Array<[number, number]>) => (buffered = ranges(...r)),
    fire: (type: string) => v.dispatchEvent(new Event(type)),
    /** Plays on for these seconds, telling the time four times a second. */
    run(seconds: number, rate = 1) {
      for (let i = 0; i < seconds * 4; i++) {
        clock += 250
        v.currentTime += 0.25 * rate
        v.dispatchEvent(new Event('timeupdate'))
      }
    },
  }
}

beforeEach(() => {
  clock = 0
  visible = 'visible'
  sent = []
  vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visible as DocumentVisibilityState)
  vi.useFakeTimers()
  stop = measureVideos((r) => sent.push(r), () => clock)
})
afterEach(() => {
  stop()
  vi.useRealTimers()
  vi.restoreAllMocks()
  cleanup()
  document.body.innerHTML = ''
})

describe('measuring plays', () => {
  it('reports how long it played, how much was loaded and that it was chosen', () => {
    const p = video(measured('post-1'))
    p.fire('play')
    p.load([0, 12])
    p.run(5)
    markChosen(p.v)
    p.fire('pause')
    expect(sent).toEqual([{ id: expect.any(String), post: 'post-1', piece: null, chosen: true, watchedMs: 5000, loadedMs: 12000, passed: 0 }])
    // Carrying on is the same play, with the whole of it.
    p.fire('play')
    p.run(5)
    p.load([10, 20])
    p.fire('ended')
    expect(sent).toHaveLength(2)
    expect(sent[1]).toMatchObject({ id: sent[0].id, watchedMs: 10_000, loadedMs: 20_000 })
  })
  it('names the clip of a reaction, and a play Home started by itself is not chosen', () => {
    const p = video(measured('take', 2))
    p.fire('play')
    p.run(2)
    p.fire('pause')
    expect(sent[0]).toMatchObject({ post: 'take', piece: 2, chosen: false })
    expect(measured('take', 1, true)).toHaveProperty('data-measure-chosen')
    expect(measured(null)).toEqual({})
  })
  it('leaves out videos nobody marked, and plays under a second', () => {
    const other = video({})
    other.fire('play')
    other.run(5)
    other.fire('pause')
    const short = video(measured('p'))
    short.fire('play')
    short.run(0.5)
    short.fire('pause')
    expect(sent).toEqual([])
  })
  it('counts real time at any speed, and no time paused or on a hidden page', () => {
    const p = video(measured('p'))
    p.fire('play')
    p.run(10, 2)
    p.fire('pause')
    expect(sent[0].watchedMs).toBe(10_000)
    clock += 60_000
    p.fire('play')
    visible = 'hidden'
    document.dispatchEvent(new Event('visibilitychange'))
    p.run(10)
    p.fire('pause')
    expect(sent.at(-1)!.watchedMs).toBe(10_000)
  })
  it('marks the minutes it played through, not the ones jumped over', () => {
    const p = video(measured('p'), 58)
    p.fire('play')
    p.run(4)
    p.v.currentTime = 500
    p.fire('seeking')
    p.run(3)
    p.fire('pause')
    expect(sent[0].passed).toBe(1 << 1)
  })
  it('reports every 30 seconds while playing, and when the player leaves the page', () => {
    const p = video(measured('p'))
    p.fire('play')
    p.run(61)
    expect(sent.map((r) => r.watchedMs)).toEqual([30_000, 60_000])
    p.v.remove()
    vi.advanceTimersByTime(5000)
    expect(sent.at(-1)!.watchedMs).toBe(61_000)
    vi.advanceTimersByTime(20_000)
    expect(sent).toHaveLength(3)
  })
  it('a player that goes on to another post is another play', () => {
    const p = video(measured('one'))
    p.fire('play')
    p.run(3)
    p.v.setAttribute('data-measure-post', 'two')
    p.fire('play')
    p.run(3)
    p.fire('pause')
    // The first is closed under its own post.
    expect(sent.map((r) => [r.post, r.watchedMs])).toEqual([['one', 3000], ['two', 3000]])
    expect(sent[0].id).not.toBe(sent[1].id)
  })
  it('keeps loaded parts the browser dropped since', () => {
    expect(addLoaded([[0, 10]], ranges([5, 20], [40, 50]))).toEqual([[0, 20], [40, 50]])
  })
  it('sends nothing while the switch is off', () => {
    stop()
    const videoPlay = vi.fn(async () => {})
    const app = () => (
      <AppApiProvider api={{ videoPlay } as unknown as AppApi}>
        <VideoMeasurement />
      </AppApiProvider>
    )
    vi.spyOn(performance, 'now').mockImplementation(() => clock)
    const play = () => {
      const p = video(measured('p'))
      p.fire('play')
      p.run(3)
      p.fire('pause')
    }
    features.on = false
    const { unmount } = render(app())
    play()
    expect(videoPlay).not.toHaveBeenCalled()
    unmount()
    features.on = true
    render(app())
    play()
    expect(videoPlay).toHaveBeenCalledTimes(1)
  })
})
