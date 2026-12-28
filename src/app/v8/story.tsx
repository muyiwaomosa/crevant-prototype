import { Fragment, type ReactNode } from 'react'
import { LinkedText } from '../../lib/linkify'

/**
 * Splitpost v8.1 (design_v3): a post's long-form story, as the reading page sets it.
 *
 * The creator writes plain text (Create's "Add a story"); nothing they type is ever read as markup. A few plain-text
 * conventions shape it:
 *   - a blank line starts a new paragraph (single line breaks are kept inside it);
 *   - a line starting "## " is a section heading;
 *   - a line starting "> " is a pull quote;
 *   - a line of three or more "-", "*" or "_" is a section break.
 * Links and @handles are linked as in a caption (LinkedText).
 *
 * Future advertising (not active): the page is laid out with places between sections where an advert could later go,
 * each a structural `<div data-ad-slot="story-N" hidden aria-hidden="true">`. A slot is empty, hidden (display: none:
 * no space, nothing for a screen reader), loads nothing and makes no network call; nothing in the app fills it. Slots
 * go after every AD_EVERY_BLOCKS blocks of the story and never after its last block, so a short story has none.
 * Turning advertising on later needs its own approved change (the founder's standing rule: no advertising rendered).
 */

export type StoryBlock = { kind: 'p' | 'h' | 'quote'; text: string } | { kind: 'break' }

/** A slot between sections after every this many blocks. */
export const AD_EVERY_BLOCKS = 4

const BREAK = /^\s*([-*_])(\s*\1){2,}\s*$/

export function parseStory(text: string | null | undefined): StoryBlock[] {
  const out: StoryBlock[] = []
  if (!text) return out
  let para: string[] = []
  const end = () => {
    const t = para.join('\n').trim()
    if (t) out.push({ kind: 'p', text: t })
    para = []
  }
  for (const raw of text.replace(/\r\n?/g, '\n').split('\n')) {
    const line = raw.replace(/\s+$/, '')
    if (line.trim() === '') {
      end()
    } else if (BREAK.test(line)) {
      end()
      if (out.length > 0 && out[out.length - 1].kind !== 'break') out.push({ kind: 'break' })
    } else if (/^##\s+\S/.test(line)) {
      end()
      out.push({ kind: 'h', text: line.replace(/^##\s+/, '') })
    } else if (/^>\s?\S/.test(line)) {
      end()
      const q = line.replace(/^>\s?/, '')
      const last = out[out.length - 1]
      // Consecutive quote lines are one quote.
      if (last && last.kind === 'quote' && para.length === 0) last.text = `${last.text}\n${q}`
      else out.push({ kind: 'quote', text: q })
    } else {
      para.push(line)
    }
  }
  end()
  while (out.length && out[out.length - 1].kind === 'break') out.pop()
  return out
}

/** About how long the story takes to read (230 words a minute, at least a minute). */
export function readMinutes(text: string | null | undefined): number {
  const words = (text ?? '').trim().split(/\s+/).filter(Boolean).length
  return Math.max(1, Math.round(words / 230))
}

/** "4 min read". */
export const readLabel = (text: string | null | undefined) => `${readMinutes(text)} min read`

/** A place an advert could go later: renders nothing visible and loads nothing (see above). */
export function AdSlot({ n }: { n: number }) {
  return <div data-ad-slot={`story-${n}`} data-testid="v8-ad-slot" hidden aria-hidden="true" />
}

function Block({ b }: { b: StoryBlock }): ReactNode {
  switch (b.kind) {
    case 'p':
      return (
        <p className="v8s-p">
          <LinkedText text={b.text} />
        </p>
      )
    case 'h':
      return <h3 className="v8s-h">{b.text}</h3>
    case 'quote':
      return (
        <blockquote className="v8s-quote">
          <p>
            <LinkedText text={b.text} />
          </p>
        </blockquote>
      )
    case 'break':
      return <hr className="v8s-break" />
  }
}

/** The story, set for reading: a ~65 character measure, generous leading, headings, pull quotes and section breaks. */
export function V8Story({ text }: { text: string }) {
  const blocks = parseStory(text)
  if (blocks.length === 0) return null
  let slot = 0
  return (
    <div className="v8s-story" data-testid="v8-story">
      {blocks.map((b, i) => {
        const showSlot = (i + 1) % AD_EVERY_BLOCKS === 0 && i < blocks.length - 1
        return (
          <Fragment key={i}>
            <Block b={b} />
            {showSlot ? <AdSlot n={++slot} /> : null}
          </Fragment>
        )
      })}
    </div>
  )
}
