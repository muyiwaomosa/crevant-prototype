// @vitest-environment jsdom
// SP-PRODUCT-005 B3.5: @handles read with the server's rule (ops.mention_handles), as links; everything else plain text.
import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it } from 'vitest'
import { MentionText, splitMentions } from './mentionText'

afterEach(cleanup)

describe('splitMentions', () => {
  it('finds handles at the start or after a non-handle character, 3 to 30 characters, not running on', () => {
    expect(splitMentions('@mia hi (@Bo_b) and @ab, x@yz.com, @' + 'a'.repeat(31) + ' @ok_1!')).toEqual([
      { text: '@mia', handle: 'mia' },
      { text: ' hi (' },
      { text: '@Bo_b', handle: 'bo_b' },
      { text: ') and @ab, x@yz.com, @' + 'a'.repeat(31) + ' ' },
      { text: '@ok_1', handle: 'ok_1' },
      { text: '!' },
    ])
  })
  it('keeps text with no handles whole, and the parts always join back to the text', () => {
    expect(splitMentions('no names here')).toEqual([{ text: 'no names here' }])
    const t = 'line\n@one\n@two@three'
    expect(splitMentions(t).map((p) => p.text).join('')).toBe(t)
  })
})

describe('MentionText', () => {
  it('links each handle to the member profile and never renders markup', () => {
    render(<MemoryRouter><p data-testid="t"><MentionText text={'<b>@mia</b> & @leo'} /></p></MemoryRouter>)
    expect(screen.getByTestId('t').textContent).toBe('<b>@mia</b> & @leo')
    expect(screen.getAllByTestId('mention-link').map((a) => a.getAttribute('href'))).toEqual(['/app/u/mia', '/app/u/leo'])
    expect(screen.getByTestId('t').querySelector('b')).toBeNull()
  })
})
