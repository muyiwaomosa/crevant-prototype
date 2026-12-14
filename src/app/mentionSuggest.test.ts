import { describe, expect, it } from 'vitest'
import { activeMention, insertMention } from './mentionSuggest'

describe('SP-PRODUCT-004 B1: the handle being written', () => {
  it('finds the handle right before the caret, at the start or after a space or punctuation', () => {
    expect(activeMention('@', 1)).toBe('')
    expect(activeMention('Lunch with @mi', 14)).toBe('mi')
    expect(activeMention('(@Mia', 5)).toBe('Mia')
    expect(activeMention('hi @mia and', 7)).toBe('mia')
  })

  it('ignores email addresses, finished handles and text with no @', () => {
    expect(activeMention('x@mi', 4)).toBeNull()
    expect(activeMention('hi @mia ', 8)).toBeNull()
    expect(activeMention('hello', 5)).toBeNull()
    expect(activeMention('@' + 'a'.repeat(31), 32)).toBeNull()
  })

  it('writes the chosen handle with one space after it (never two) and puts the caret after the handle', () => {
    expect(insertMention('Lunch with @mi', 14, 'mia')).toEqual({ text: 'Lunch with @mia ', caret: 16 })
    expect(insertMention('@mi and you', 3, 'mia')).toEqual({ text: '@mia and you', caret: 4 })
  })
})
