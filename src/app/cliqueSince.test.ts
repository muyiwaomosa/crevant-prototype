import { describe, expect, it } from 'vitest'
import { cliqueSinceLabel } from './cliqueSince'

describe('cliqueSinceLabel (SP-PRODUCT-004 My Clique and profile concepts)', () => {
  const now = new Date('2026-12-15T12:00:00')
  it('says "Added this week" for the last 7 days', () => {
    expect(cliqueSinceLabel('2026-12-15T09:00:00', now)).toBe('Added this week')
    expect(cliqueSinceLabel('2026-12-09T13:00:00', now)).toBe('Added this week')
  })
  it('names the month after that, and the year when it was another year', () => {
    expect(cliqueSinceLabel('2026-03-04T10:00:00', now)).toBe('In your Clique since March')
    expect(cliqueSinceLabel('2026-12-01T10:00:00', now)).toBe('In your Clique since December')
    expect(cliqueSinceLabel('2025-08-20T10:00:00', now)).toBe('In your Clique since August 2025')
  })
  it('says nothing for a date it cannot read', () => {
    expect(cliqueSinceLabel('not a date', now)).toBeNull()
  })
})
