import { describe, expect, it } from 'vitest'
import { MAX_MARKS, PLAIN, fitMarks, isPlain, parseTextStyle, styledRuns, toCharRange, toggleMark } from './textStyle'

describe('SP-PRODUCT-004 2.7: reading a stored style', () => {
  const body = 'Start over, quietly.'
  it('keeps a valid style and sorts its marks', () => {
    const s = parseTextStyle({ v: 1, background: 'seafoam', align: 'center', marks: [{ start: 12, end: 19, kind: 'cobalt' }, { start: 0, end: 5, kind: 'bold' }] }, body)
    expect(s).toEqual({ v: 1, background: 'seafoam', align: 'center', marks: [{ start: 0, end: 5, kind: 'bold' }, { start: 12, end: 19, kind: 'cobalt' }] })
  })

  it('shows plain text for anything unknown, out of range or overlapping', () => {
    expect(parseTextStyle(null, body)).toBeNull()
    expect(parseTextStyle('<b>hi</b>', body)).toBeNull()
    expect(parseTextStyle({ v: 2, background: 'white', align: 'left', marks: [] }, body)).toBeNull()
    expect(parseTextStyle({ v: 1, background: 'red', align: 'left', marks: [] }, body)).toBeNull()
    expect(parseTextStyle({ v: 1, background: 'white', align: 'right', marks: [] }, body)).toBeNull()
    expect(parseTextStyle({ v: 1, background: 'white', align: 'left', marks: [{ start: 0, end: 99, kind: 'bold' }] }, body)).toBeNull()
    expect(parseTextStyle({ v: 1, background: 'white', align: 'left', marks: [{ start: 3, end: 3, kind: 'bold' }] }, body)).toBeNull()
    expect(parseTextStyle({ v: 1, background: 'white', align: 'left', marks: [{ start: 0, end: 2, kind: 'script' }] }, body)).toBeNull()
    expect(parseTextStyle({ v: 1, background: 'white', align: 'left', marks: [{ start: 0, end: 5, kind: 'bold' }, { start: 4, end: 8, kind: 'bold' }] }, body)).toBeNull()
    expect(parseTextStyle({ v: 1, background: 'white', align: 'left', marks: Array.from({ length: MAX_MARKS + 1 }, (_, i) => ({ start: i, end: i + 1, kind: 'bold' })) }, 'x'.repeat(40))).toBeNull()
  })

  it('allows different kinds on the same words', () => {
    expect(parseTextStyle({ v: 1, background: 'white', align: 'left', marks: [{ start: 0, end: 5, kind: 'bold' }, { start: 0, end: 5, kind: 'underline' }] }, body)).not.toBeNull()
  })
})

describe('SP-PRODUCT-004 2.7: runs, positions and choosing emphasis', () => {
  it('splits into runs with the marks covering each', () => {
    expect(styledRuns('Start over, quietly.', [{ start: 0, end: 5, kind: 'bold' }, { start: 3, end: 10, kind: 'cobalt' }])).toEqual([
      { text: 'Sta', kinds: ['bold'] },
      { text: 'rt', kinds: ['bold', 'cobalt'] },
      { text: ' over', kinds: ['cobalt'] },
      { text: ', quietly.', kinds: [] },
    ])
    expect(styledRuns('plain', [])).toEqual([{ text: 'plain', kinds: [] }])
  })

  it('counts emoji as one character', () => {
    expect(toCharRange('👋 hi there', 3, 5)).toEqual({ start: 2, end: 4 })
    expect(styledRuns('👋 hi', [{ start: 0, end: 1, kind: 'bold' }])).toEqual([{ text: '👋', kinds: ['bold'] }, { text: ' hi', kinds: [] }])
  })

  it('toggles a kind on, merges touching marks, and toggles it off again', () => {
    let s = toggleMark(PLAIN, 0, 5, 'bold')
    s = toggleMark(s, 5, 10, 'bold')
    expect(s.marks).toEqual([{ start: 0, end: 10, kind: 'bold' }])
    s = toggleMark(s, 3, 6, 'bold')
    expect(s.marks).toEqual([{ start: 0, end: 3, kind: 'bold' }, { start: 6, end: 10, kind: 'bold' }])
    s = toggleMark(s, 0, 4, 'underline')
    expect(s.marks).toContainEqual({ start: 0, end: 4, kind: 'underline' })
    expect(toggleMark(PLAIN, 4, 4, 'bold')).toBe(PLAIN)
  })

  it('drops marks the edited text no longer reaches, and knows a plain style', () => {
    const s = toggleMark(toggleMark(PLAIN, 0, 3, 'bold'), 5, 12, 'cobalt')
    expect(fitMarks(s, 'Hello').marks).toEqual([{ start: 0, end: 3, kind: 'bold' }])
    expect(isPlain(PLAIN)).toBe(true)
    expect(isPlain(null)).toBe(true)
    expect(isPlain({ ...PLAIN, align: 'center' })).toBe(false)
  })
})
