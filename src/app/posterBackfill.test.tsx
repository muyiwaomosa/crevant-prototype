// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AppApi, VideoLinks } from './api'
import { BACKFILL_DELAY_MS, backfillPosters, usePosterBackfill } from './posterBackfill'

// The hook reads the member's data layer from context; here it is the fake the test sets.
let current: Partial<AppApi> | null = null
vi.mock('./AppApiContext', () => ({ useAppApi: () => current }))

type Missing = Array<{ postId: string; uploadId: string }>

function fake(missing: Missing, links: Record<string, VideoLinks> = Object.fromEntries(missing.map((m) => [m.postId, { src: `https://v.test/${m.postId}.mp4`, poster: null }]))) {
  const calls: string[] = []
  const api = {
    myVideosWithoutPoster: vi.fn(async () => (calls.push('list'), missing)),
    videoLinks: vi.fn(async (ids: string[]) => (calls.push(`links:${ids.join(',')}`), Object.fromEntries(ids.filter((i) => links[i]).map((i) => [i, links[i]])))),
    uploadVideoPoster: vi.fn(async (uploadId: string) => void calls.push(`poster:${uploadId}`)),
  }
  return { api, calls }
}
const jpeg = () => new Blob([new Uint8Array([0xff, 0xd8, 0xff])], { type: 'image/jpeg' })

describe('SP-PRODUCT-007 poster backfill (one visit)', () => {
  it('adds at most three posters, one at a time, newest first, from each video\'s own signed link', async () => {
    const missing = ['1', '2', '3', '4'].map((n) => ({ postId: `p${n}`, uploadId: `u${n}` }))
    const { api, calls } = fake(missing)
    const captured: string[] = []
    let inFlight = 0
    let most = 0
    const capture = async (src: string) => {
      inFlight += 1
      most = Math.max(most, inFlight)
      captured.push(src)
      await Promise.resolve()
      inFlight -= 1
      return jpeg()
    }
    expect(await backfillPosters(api, { capture })).toBe(3)
    expect(calls).toEqual(['list', 'links:p1,p2,p3', 'poster:u1', 'poster:u2', 'poster:u3'])
    expect(captured).toEqual(['https://v.test/p1.mp4', 'https://v.test/p2.mp4', 'https://v.test/p3.mp4'])
    expect(most).toBe(1)
  })

  it('skips a video that has a poster after all, one with no link, and a frame the browser could not make', async () => {
    const missing = ['1', '2', '3'].map((n) => ({ postId: `p${n}`, uploadId: `u${n}` }))
    const { api, calls } = fake(missing, { p1: { src: 'https://v.test/p1.mp4', poster: 'https://v.test/p1.jpg' }, p3: { src: 'https://v.test/p3.mp4', poster: null } })
    const capture = vi.fn(async () => null)
    expect(await backfillPosters(api, { capture })).toBe(0)
    expect(capture).toHaveBeenCalledTimes(1)
    expect(capture).toHaveBeenCalledWith('https://v.test/p3.mp4')
    expect(calls.filter((c) => c.startsWith('poster:'))).toEqual([])
  })

  it('a refused upload does not stop the rest, and nothing throws when the list or the links fail', async () => {
    const missing = ['1', '2'].map((n) => ({ postId: `p${n}`, uploadId: `u${n}` }))
    const { api } = fake(missing)
    api.uploadVideoPoster.mockImplementationOnce(async () => {
      throw new Error('not_found')
    })
    expect(await backfillPosters(api, { capture: async () => jpeg() })).toBe(1)
    expect(api.uploadVideoPoster).toHaveBeenCalledTimes(2)
    const broken = fake(missing)
    broken.api.videoLinks.mockImplementationOnce(async () => {
      throw new Error('offline')
    })
    expect(await backfillPosters(broken.api, { capture: async () => jpeg() })).toBe(0)
    broken.api.myVideosWithoutPoster.mockImplementationOnce(async () => {
      throw new Error('offline')
    })
    expect(await backfillPosters(broken.api, { capture: async () => jpeg() })).toBe(0)
    expect(broken.api.uploadVideoPoster).not.toHaveBeenCalled()
  })

  it('stops when the owner leaves, and does nothing where the server has no list', async () => {
    const missing = ['1', '2', '3'].map((n) => ({ postId: `p${n}`, uploadId: `u${n}` }))
    const { api } = fake(missing)
    let left = false
    const capture = async () => ((left = true), jpeg())
    expect(await backfillPosters(api, { capture, cancelled: () => left })).toBe(0)
    expect(api.uploadVideoPoster).not.toHaveBeenCalled()
    const { videoLinks, uploadVideoPoster } = fake(missing).api
    expect(await backfillPosters({ videoLinks, uploadVideoPoster }, { capture })).toBe(0)
    expect(videoLinks).not.toHaveBeenCalled()
  })
})

describe('SP-PRODUCT-007 poster backfill on the profile', () => {
  afterEach(() => {
    cleanup()
    vi.useRealTimers()
    Object.defineProperty(navigator, 'connection', { value: undefined, configurable: true })
  })
  function Probe({ own }: { own: boolean }) {
    usePosterBackfill(own)
    return null
  }
  const mount = (api: Partial<AppApi>, own: boolean) => {
    current = api
    return render(<Probe own={own} />)
  }

  it('runs once, after the profile settles, only on the owner\'s own profile', async () => {
    vi.useFakeTimers()
    const { api } = fake([])
    const visitor = mount(api, false)
    await act(async () => void vi.advanceTimersByTime(BACKFILL_DELAY_MS * 3))
    expect(api.myVideosWithoutPoster).not.toHaveBeenCalled()
    visitor.unmount()
    const owner = mount(api, true)
    await act(async () => void vi.advanceTimersByTime(BACKFILL_DELAY_MS - 1))
    expect(api.myVideosWithoutPoster).not.toHaveBeenCalled()
    await act(async () => void vi.advanceTimersByTime(1))
    expect(api.myVideosWithoutPoster).toHaveBeenCalledTimes(1)
    owner.rerender(<Probe own />)
    await act(async () => void vi.advanceTimersByTime(BACKFILL_DELAY_MS * 3))
    expect(api.myVideosWithoutPoster).toHaveBeenCalledTimes(1)
  })

  it('leaving before it starts, or Save Data, means no backfill', async () => {
    vi.useFakeTimers()
    const { api } = fake([])
    const early = mount(api, true)
    early.unmount()
    await act(async () => void vi.advanceTimersByTime(BACKFILL_DELAY_MS * 3))
    expect(api.myVideosWithoutPoster).not.toHaveBeenCalled()
    Object.defineProperty(navigator, 'connection', { value: { saveData: true }, configurable: true })
    mount(api, true)
    await act(async () => void vi.advanceTimersByTime(BACKFILL_DELAY_MS * 3))
    expect(api.myVideosWithoutPoster).not.toHaveBeenCalled()
  })
})
