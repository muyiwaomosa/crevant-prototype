import { describe, expect, it } from 'vitest'
import { STATEMENT_LG_MAX, STATEMENT_XL_MAX, formatTextPost } from './textPostFormat'

describe('SP-PRODUCT-004 Phase 2: automatic text post formatting', () => {
  it('sets short posts as statements, one step smaller past 60 characters', () => {
    expect(formatTextPost('Sunday lunch, one pan.')).toEqual({ kind: 'statement', size: 'xl', text: 'Sunday lunch, one pan.' })
    expect(formatTextPost('a'.repeat(STATEMENT_XL_MAX))).toMatchObject({ kind: 'statement', size: 'xl' })
    expect(formatTextPost('a'.repeat(STATEMENT_XL_MAX + 1))).toMatchObject({ kind: 'statement', size: 'lg' })
    expect(formatTextPost('a'.repeat(STATEMENT_LG_MAX))).toMatchObject({ kind: 'statement', size: 'lg' })
  })

  it('sets anything longer for reading', () => {
    expect(formatTextPost('a'.repeat(STATEMENT_LG_MAX + 1))).toMatchObject({ kind: 'reading' })
  })

  it('uses only a short, separated first line as the headline, unchanged', () => {
    expect(formatTextPost('The quiet work of starting over.\nI thought it would feel big.')).toEqual({
      kind: 'headline',
      headline: 'The quiet work of starting over.',
      rest: 'I thought it would feel big.',
    })
    // A first line that is too long, or nothing after it, is not a headline.
    expect(formatTextPost(`${'a'.repeat(73)}\nmore`).kind).not.toBe('headline')
    expect(formatTextPost('Just one line\n\n').kind).toBe('statement')
    expect(formatTextPost('Hi\nthere').kind).not.toBe('headline')
  })

  it('counts characters, not code units, so emoji do not push a post into a smaller size', () => {
    expect(formatTextPost('🎉'.repeat(STATEMENT_XL_MAX))).toMatchObject({ kind: 'statement', size: 'xl' })
  })

  it('never returns emphasis: the result holds only the post’s own text', () => {
    const f = formatTextPost('What if the promotion you prayed for also brings the test you needed?')
    expect(Object.keys(f).sort()).toEqual(['kind', 'size', 'text'])
  })
})
