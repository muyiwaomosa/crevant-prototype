import { describe, expect, it } from 'vitest'
import { contrastRatio } from '../v8Colour'
import { PERSON_COLOURS, personColour, rowColours } from './person'

describe('person colours', () => {
  it('is the same colour for the same person, always one of the palette', () => {
    for (const id of ['a', 'lena', '00000000-0000-4000-8000-000000000003']) {
      expect(personColour(id)).toBe(personColour(id))
      expect(PERSON_COLOURS).toContain(personColour(id))
    }
  })
  it('keeps text readable on every tint, and on white (AA)', () => {
    for (const c of PERSON_COLOURS) {
      expect(contrastRatio(c.ink, c.tint), c.name).toBeGreaterThanOrEqual(4.5)
      expect(contrastRatio('#101A36', c.tint), c.name).toBeGreaterThanOrEqual(7)
      expect(contrastRatio('#4A5270', c.tint), c.name).toBeGreaterThanOrEqual(4.5)
    }
  })
  it('keeps text readable on the full colour (the author’s band, React, Watch)', () => {
    for (const c of PERSON_COLOURS) expect(contrastRatio(c.on, c.ring), c.name).toBeGreaterThanOrEqual(6)
  })
  it('never puts the same colour on two neighbours in a row', () => {
    const row = rowColours(['x', 'x', 'x', 'y', 'z', 'z'])
    for (let i = 1; i < row.length; i++) expect(row[i]).not.toBe(row[i - 1])
  })
})
