// @vitest-environment jsdom
// SP-PRODUCT-004 3.3 (take_sequencing): the player. Real playback cannot run in CI; media events are fired by hand,
// which proves the order and timing logic, not real device playback.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SequencePlayer, STILL_MS, type PlayerPiece } from './takePlayer'
import { TEXT_SHOW_MS } from './takeSequence'

const intro: PlayerPiece = { placement: 'before', atMs: null, text: null, clipSrc: 'blob:intro', durationMs: 3000 }
const pauseAt5: PlayerPiece = { placement: 'pause', atMs: 5000, text: 'Look at this part', clipSrc: null, durationMs: null }
const side8: PlayerPiece = { placement: 'alongside', atMs: 8000, text: null, clipSrc: 'blob:side', durationMs: 2000 }
const closing: PlayerPiece = { placement: 'after', atMs: null, text: 'That is my take.', clipSrc: null, durationMs: null }
const original = { kind: 'video' as const, src: 'https://x.test/original.mp4', poster: null, durationMs: 20000 }
const stepOf = () => screen.getByTestId('sequence-player').dataset.step
const tick = (el: HTMLElement, seconds: number) => {
  Object.defineProperty(el, 'currentTime', { value: seconds, writable: true, configurable: true })
  fireEvent.timeUpdate(el)
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(() => Promise.resolve())
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined)
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('SP-PRODUCT-004 3.3: a sequenced take plays as one video', () => {
  it('plays the intro, the original until the pause, the comment, the rest of the original with the alongside clip, then the closing', () => {
    render(<SequencePlayer original={original} pieces={[intro, pauseAt5, side8, closing]} creditName="Priya" />)
    expect(stepOf()).toBe('ready')
    fireEvent.click(screen.getByTestId('sequence-play'))
    // Intro first: the member is never made to play the original before it.
    expect(stepOf()).toBe('before')
    expect(screen.getByTestId('sequence-label').textContent).toBe('Intro')
    fireEvent.ended(screen.getByTestId('sequence-piece-clip'))
    expect(stepOf()).toBe('original')
    expect(screen.getByTestId('sequence-label').textContent).toBe('Original by Priya')
    const o = screen.getByTestId('sequence-original')
    tick(o, 4.9)
    expect(stepOf()).toBe('original')
    tick(o, 5.0)
    // The original freezes while the comment shows over it.
    expect(stepOf()).toBe('pause')
    expect(screen.getByTestId('sequence-piece-text').textContent).toBe('Look at this part')
    expect(screen.getByTestId('sequence-label').textContent).toBe('Comment at 0:05')
    act(() => vi.advanceTimersByTime(TEXT_SHOW_MS))
    // Then it carries on from the same moment.
    expect(stepOf()).toBe('original')
    tick(o, 8.1)
    expect(screen.getByTestId('sequence-alongside').getAttribute('src')).toBe('blob:side')
    fireEvent.ended(screen.getByTestId('sequence-alongside'))
    expect(screen.queryByTestId('sequence-alongside')).toBeNull()
    fireEvent.ended(o)
    expect(stepOf()).toBe('after')
    expect(screen.getByTestId('sequence-piece-text').textContent).toBe('That is my take.')
    act(() => vi.advanceTimersByTime(TEXT_SHOW_MS))
    expect(stepOf()).toBe('done')
    expect(screen.getByTestId('sequence-replay')).toBeTruthy()
  })

  it('pausing holds a text piece on screen, and skip moves on', () => {
    render(<SequencePlayer original={original} pieces={[{ ...closing, placement: 'before' }]} creditName="Priya" autoStart />)
    expect(stepOf()).toBe('before')
    act(() => vi.advanceTimersByTime(1000))
    fireEvent.click(screen.getByTestId('sequence-pause'))
    act(() => vi.advanceTimersByTime(TEXT_SHOW_MS * 2))
    expect(stepOf()).toBe('before')
    fireEvent.click(screen.getByTestId('sequence-pause'))
    act(() => vi.advanceTimersByTime(TEXT_SHOW_MS - 1000))
    expect(stepOf()).toBe('original')
    fireEvent.click(screen.getByTestId('sequence-skip'))
    expect(stepOf()).toBe('done')
  })

  it('an original that is not a video shows between the intro and the closing for a moment', () => {
    render(<SequencePlayer original={{ kind: 'still', node: <p>Just words</p> }} pieces={[{ ...closing, placement: 'before', text: 'First' }, closing]} creditName="Priya" autoStart />)
    act(() => vi.advanceTimersByTime(TEXT_SHOW_MS))
    expect(stepOf()).toBe('original')
    expect(screen.getByTestId('sequence-original').textContent).toBe('Just words')
    act(() => vi.advanceTimersByTime(STILL_MS))
    expect(stepOf()).toBe('after')
  })

  it('plays nothing that counts: plain video elements, no viewing session', () => {
    render(<SequencePlayer original={original} pieces={[intro]} creditName="Priya" autoStart />)
    expect(document.querySelectorAll('[data-testid="post-video"]').length).toBe(0)
  })
})
