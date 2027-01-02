// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render } from '@testing-library/react'
import { MemoryRouter, useNavigate } from 'react-router-dom'
import { AWAY_MS, AppUpdate, midTask, newerVersion, updateOnPull } from './appUpdate'

const entries: { job: { snapshot: { phase: string } } }[] = []
vi.mock('./publishingStore', () => ({ usePublishing: () => ({ entries }) }))

const page = (v: string) => `<html><head><script type="module" src="/assets/index-${v}.js"></script><link rel="stylesheet" href="/assets/index-css1.css"></head></html>`
let live = ''
let hidden = false
let go: (to: string) => void = () => {}
const reload = vi.fn()

function Nav() {
  go = useNavigate()
  return null
}
const open = () =>
  render(
    <MemoryRouter initialEntries={['/app']}>
      <AppUpdate reload={reload} />
      <Nav />
    </MemoryRouter>,
  )
const settle = (ms = 0) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)))
const show = (v: boolean) => {
  hidden = !v
  fireEvent(document, new Event('visibilitychange'))
}
const comeBack = async (away = AWAY_MS) => {
  show(false)
  vi.advanceTimersByTime(away)
  show(true)
  await settle()
}
const put = (html: string) => {
  const d = document.createElement('div')
  d.innerHTML = html
  document.body.append(d)
  return d
}

beforeEach(() => {
  vi.useFakeTimers()
  sessionStorage.clear()
  entries.length = 0
  reload.mockClear()
  live = page('new1')
  hidden = false
  vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => (hidden ? 'hidden' : 'visible'))
  document.head.innerHTML = '<link rel="modulepreload" href="/assets/index-old1.js"><link rel="stylesheet" href="/assets/index-css1.css"><link rel="modulepreload" href="/assets/Lazy-1.js">'
  vi.stubGlobal('fetch', vi.fn(async () => new Response(live)))
})
afterEach(() => {
  cleanup()
  document.head.innerHTML = ''
  document.body.innerHTML = ''
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('an app left open gets the new version', () => {
  it('coming back after a while loads a newer version', async () => {
    open()
    await comeBack()
    expect(fetch).toHaveBeenCalledWith('/', { cache: 'no-store' })
    expect(reload).toHaveBeenCalledTimes(1)
  })

  it('the same version, or a change of style only', async () => {
    live = page('old1')
    open()
    await comeBack()
    expect(reload).not.toHaveBeenCalled()
    live = page('old1').replace('css1', 'css2')
    await comeBack()
    expect(reload).toHaveBeenCalledTimes(1)
  })

  it('a quick look away asks for nothing', async () => {
    open()
    await comeBack(AWAY_MS - 1)
    expect(fetch).not.toHaveBeenCalled()
  })

  it('never twice for the same version, so it cannot loop', async () => {
    open()
    await comeBack()
    await comeBack()
    expect(reload).toHaveBeenCalledTimes(1)
    live = page('new2')
    await comeBack()
    expect(reload).toHaveBeenCalledTimes(2)
  })

  it('waits while something is typed, then updates at the next page', async () => {
    open()
    const box = put('<textarea></textarea>').querySelector('textarea')!
    box.value = 'half a thought'
    await comeBack()
    act(() => go('/app/discover'))
    await settle(100)
    expect(reload).not.toHaveBeenCalled()
    box.value = ''
    act(() => go('/app/activity'))
    await settle(100)
    expect(reload).toHaveBeenCalledTimes(1)
  })

  it('waits while a post is uploading, or failed and can be retried', async () => {
    entries.push({ job: { snapshot: { phase: 'uploading' } } })
    open()
    await comeBack()
    entries[0].job.snapshot.phase = 'failed'
    await comeBack()
    expect(reload).not.toHaveBeenCalled()
  })

  it('someone already using the app again is not interrupted', async () => {
    open()
    show(false)
    vi.advanceTimersByTime(AWAY_MS)
    show(true)
    fireEvent.pointerDown(document.body)
    await settle()
    expect(reload).not.toHaveBeenCalled()
    act(() => go('/app/discover'))
    await settle(100)
    expect(reload).toHaveBeenCalledTimes(1)
  })

  it('tries once more when the phone is not online yet, and gives up quietly', async () => {
    vi.mocked(fetch).mockRejectedValueOnce(new TypeError('Load failed'))
    open()
    await comeBack()
    expect(reload).not.toHaveBeenCalled()
    await settle(2000)
    expect(reload).toHaveBeenCalledTimes(1)
  })

  it('pull to refresh updates too', async () => {
    open()
    updateOnPull()
    await settle()
    expect(reload).toHaveBeenCalledTimes(1)
  })

  it('a page that is not the app is never a new version', async () => {
    live = '<html>Sign in to this network</html>'
    expect(await newerVersion()).toBeNull()
    vi.mocked(fetch).mockResolvedValueOnce(new Response(page('new1'), { status: 503 }))
    expect(await newerVersion()).toBeNull()
  })
})

describe('midTask', () => {
  it('a camera or full-screen layer, a picked photo, or sound playing', () => {
    expect(midTask()).toBe(false)
    for (const html of ['<div role="dialog" aria-modal="true"></div>', '<img src="blob:x">', '<div data-sheet-layer></div>']) {
      const d = put(html)
      expect(midTask()).toBe(true)
      d.remove()
    }
    const v = put('<video></video>').querySelector('video')!
    Object.defineProperty(v, 'paused', { value: false })
    v.muted = true
    expect(midTask()).toBe(false)
    v.muted = false
    expect(midTask()).toBe(true)
  })

  it('a required policy step does not hold it back: the new version may carry the text it needs', () => {
    put('<div role="dialog" aria-modal="true" data-sheet-layer="" data-policy-layer=""></div>')
    expect(midTask()).toBe(false)
  })
})
