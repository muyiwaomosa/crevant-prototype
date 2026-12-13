import { describe, expect, it } from 'vitest'
import { createCompletionTracker } from './videoCompletion'

const play = { playing: true, visible: true }

describe('video completion tracker', () => {
  it('records continuous playback as one interval', () => {
    const t = createCompletionTracker()
    for (let ms = 0; ms <= 5000; ms += 250) t.onTime(ms, play)
    expect(t.take()).toEqual([[0, 5000, 1]])
    expect(t.take()).toEqual([])
  })

  it('never counts a seek or a jump ahead', () => {
    const t = createCompletionTracker()
    t.onTime(0, play)
    t.onTime(1000, play)
    t.onTime(19000, play) // jumped to the end
    t.onTime(19250, play)
    t.onTime(5000, { ...play, seeking: true })
    expect(t.take()).toEqual([[0, 1000, 1], [19000, 19250, 1]])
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
    expect(t.take()).toEqual([[0, 1000, 1], [3250, 3500, 1]])
  })

  it('PTS-2: records the speed of each part; 1.25x to 2x counts, faster playback is not recorded', () => {
    const t = createCompletionTracker()
    for (let ms = 0; ms <= 3000; ms += 375) t.onTime(ms, { ...play, rate: 1.5 })
    for (let ms = 3500; ms <= 5500; ms += 500) t.onTime(ms, { ...play, rate: 2 })
    for (let ms = 6250; ms <= 9250; ms += 750) t.onTime(ms, { ...play, rate: 3 })
    for (let ms = 9500; ms <= 10000; ms += 250) t.onTime(ms, play)
    expect(t.take()).toEqual([
      [0, 3000, 1.5],
      [3000, 5500, 2],
      [9500, 10000, 1],
    ])
  })

  it('PTS-2: a step at a higher speed is still playback, a jump is not', () => {
    const t = createCompletionTracker()
    t.onTime(0, { ...play, rate: 2 })
    t.onTime(2500, { ...play, rate: 2 }) // 1.25 s of real time at 2x
    t.onTime(9000, { ...play, rate: 2 }) // a jump
    expect(t.take()).toEqual([[0, 2500, 2]])
  })
})
