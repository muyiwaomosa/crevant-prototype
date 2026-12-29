// @vitest-environment jsdom
// Splitpost v8.1: the long-form story of a post (the blog reading page). Plain text with a few marks becomes paragraphs,
// headings, pull quotes and section breaks; the read time is counted; and the future ad slots are structural only:
// hidden, empty, no network, nothing rendered.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { AD_EVERY_BLOCKS, V8Story, parseStory, readLabel, readMinutes } from './story'

afterEach(cleanup)

describe('the story', () => {
  it('reads paragraphs, ## headings, > pull quotes (lines merged) and --- breaks; nothing else is markup', () => {
    const text = 'First line\nstill first.\n\n## A heading\n\n> Faith is\n> not fear.\n\n---\n\nLast **not bold** <b>x</b>\n\n\n'
    expect(parseStory(text)).toEqual([
      { kind: 'p', text: 'First line\nstill first.' },
      { kind: 'h', text: 'A heading' },
      { kind: 'quote', text: 'Faith is\nnot fear.' },
      { kind: 'break' },
      { kind: 'p', text: 'Last **not bold** <b>x</b>' },
    ])
    expect(parseStory('')).toEqual([])
    expect(parseStory(null)).toEqual([])
    // A break never opens or closes the story, and two never follow each other.
    expect(parseStory('***\n\n___')).toEqual([])
    expect(parseStory('a\n\n---\n\n***\n\nb')).toEqual([{ kind: 'p', text: 'a' }, { kind: 'break' }, { kind: 'p', text: 'b' }])
  })

  it('counts the read time at 230 words a minute, at least one', () => {
    expect(readMinutes(null)).toBe(1)
    expect(readMinutes('one two')).toBe(1)
    expect(readMinutes(Array(460).fill('word').join(' '))).toBe(2)
    expect(readMinutes(Array(1150).fill('word').join(' '))).toBe(5)
    expect(readLabel(Array(920).fill('w').join(' '))).toBe('4 min read')
  })

  it('renders the blocks as text (no HTML from the story), with a hidden, empty ad slot after every fourth block but the last', () => {
    const fetchSpy = vi.fn()
    vi.stubGlobal('fetch', fetchSpy)
    const paras = Array.from({ length: 9 }, (_, i) => `Paragraph ${i + 1}`)
    const { container } = render(<V8Story text={[...paras.slice(0, 2), '## Into the fire', '> Not a hair was singed.', ...paras.slice(2), '<img src=x onerror=alert(1)>'].join('\n\n')} />)
    expect(screen.getByRole('heading', { name: 'Into the fire' })).toBeTruthy()
    expect(container.querySelector('blockquote')?.textContent).toBe('Not a hair was singed.')
    expect(container.querySelector('img')).toBeNull()
    expect(screen.getByText('<img src=x onerror=alert(1)>')).toBeTruthy()
    const slots = [...container.querySelectorAll('[data-ad-slot]')]
    // 12 blocks: slots after the 4th and the 8th (never after the last).
    expect(slots.map((s) => s.getAttribute('data-ad-slot'))).toEqual(['story-1', 'story-2'])
    expect(AD_EVERY_BLOCKS).toBe(4)
    for (const s of slots) {
      expect(s.hasAttribute('hidden')).toBe(true)
      expect(s.getAttribute('aria-hidden')).toBe('true')
      expect(s.childNodes).toHaveLength(0)
      expect(s.textContent).toBe('')
    }
    expect(container.querySelectorAll('iframe, script')).toHaveLength(0)
    expect(fetchSpy).not.toHaveBeenCalled()
    vi.unstubAllGlobals()
  })

  it('a short story has no ad slot', () => {
    const { container } = render(<V8Story text={'One\n\nTwo\n\nThree\n\nFour'} />)
    expect(container.querySelectorAll('[data-ad-slot]')).toHaveLength(0)
    expect(container.querySelectorAll('p')).toHaveLength(4)
  })
})
