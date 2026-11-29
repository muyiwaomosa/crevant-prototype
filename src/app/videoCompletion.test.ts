import { describe, expect, it } from 'vitest'
import { createCompletionTracker } from './videoCompletion'

const play = { playing: true, visible: true }

describe('video completion tracker', () => {
  it('records continuous playback as one interval', () => {
    const t = createCompletionTracker()
    for (let ms = 0; ms <= 5000; ms += 250) t.onTime(ms, play)
    expect(t.take()).toEqual([[0, 5000]])
    expect(t.take()).toEqual([])
  })

  it('never counts a seek or a jump ahead', () => {
    const t = createCompletionTracker()
    t.onTime(0, play)
    t.onTime(1000, play)
    t.onTime(19000, play) // jumped to the end
    t.onTime(19250, play)
    t.onTime(5000, { ...play, seeking: true })
    expect(t.take()).toEqual([[0, 1000], [19000, 19250]])
  })

  it('never counts playback while paused or while the page is hidden', () => {
    const t = createCompletionTracker()
    t.onTime(0, play)
    t.onTime(1000, play)
    t.onTime(2000, { playing: true, visible: false })
    t.onTime(3000, { playing: true, visible: false })
    t.onTime(3250, play)
    t.onTime(3500, play)
    t.onTime(4000, { playing: false, visible: true })
    expect(t.take()).toEqual([[0, 1000], [3250, 3500]])
  })
})
