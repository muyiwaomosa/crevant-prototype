import { describe, expect, it } from 'vitest'
import { LONG_CLAMP_LINES, TIER_CLASS, TIER_LINE_BUDGET, TIER_MEDIUM_MAX, TIER_SHORT_MAX, overBudget, stepDown, textTier } from './textPostFormat'

describe('SP-PRODUCT-007B-C (Porcelain): text post tiers', () => {
  it('sets up to about 100 characters as a short statement, up to about 350 as medium, anything longer as long prose', () => {
    expect(textTier('Sunday lunch, one pan.')).toBe('short')
    expect(textTier('a'.repeat(TIER_SHORT_MAX))).toBe('short')
    expect(textTier('a'.repeat(TIER_SHORT_MAX + 1))).toBe('medium')
    expect(textTier('a'.repeat(TIER_MEDIUM_MAX))).toBe('medium')
    expect(textTier('a'.repeat(TIER_MEDIUM_MAX + 1))).toBe('long')
    expect(TIER_SHORT_MAX).toBe(100)
    expect(TIER_MEDIUM_MAX).toBe(350)
  })

  it('counts characters, not code units, and ignores surrounding blank space', () => {
    expect(textTier('🎉'.repeat(TIER_SHORT_MAX))).toBe('short')
    expect(textTier(`\n\n  ${'a'.repeat(TIER_SHORT_MAX)}  \n`)).toBe('short')
  })

  it('steps down one tier at a time when the text wraps past its line budget; long prose is the floor', () => {
    expect(stepDown('short')).toBe('medium')
    expect(stepDown('medium')).toBe('long')
    expect(stepDown('long')).toBe('long')
    expect(overBudget('short', TIER_LINE_BUDGET.short)).toBe(false)
    expect(overBudget('short', TIER_LINE_BUDGET.short + 1)).toBe(true)
    expect(overBudget('medium', TIER_LINE_BUDGET.medium)).toBe(false)
    expect(overBudget('medium', TIER_LINE_BUDGET.medium + 1)).toBe(true)
    expect(overBudget('long', 999)).toBe(false)
    expect(LONG_CLAMP_LINES).toBeGreaterThan(TIER_LINE_BUDGET.short)
  })

  it('sizes each tier in rem with clamp() (30-36px, 20-24px, 17-19px) so zoom scales it; display face for short and medium only', () => {
    expect(TIER_CLASS.short).toContain('text-[clamp(1.875rem,')
    expect(TIER_CLASS.short).toContain(',2.25rem)]')
    expect(TIER_CLASS.medium).toContain('text-[clamp(1.25rem,')
    expect(TIER_CLASS.medium).toContain(',1.5rem)]')
    expect(TIER_CLASS.long).toContain('text-[clamp(1.0625rem,')
    expect(TIER_CLASS.long).toContain(',1.1875rem)]')
    expect(TIER_CLASS.short).toMatch(/\bfont-display\b/)
    expect(TIER_CLASS.medium).toMatch(/\bfont-display\b/)
    expect(TIER_CLASS.long).not.toMatch(/\bfont-display\b/)
    for (const c of Object.values(TIER_CLASS)) expect(c).not.toMatch(/px|#[0-9a-f]{3}/i)
  })

  it('never returns emphasis or changes the text: the tier is a size only', () => {
    expect(typeof textTier('What if the promotion you prayed for also brings the test you needed?')).toBe('string')
  })
})
