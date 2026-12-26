// @vitest-environment jsdom
// v8.3: the Stacked reaction thumbnail's front card always has a picture: a sequenced video reaction shows its first
// clip's poster (reactionPoster.ts); without one, the neutral video card; a words reaction keeps its quote.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { AppApiProvider } from '../AppApiContext'
import type { AppApi } from '../api'
import { V8_LIGHT_BLOCKS } from '../v8Colour'
import { ReactionThumbArt, type ReactionThumbData } from './reactionThumb'
import { forgetSequencePosters } from './reactionPoster'

afterEach(() => {
  cleanup()
  forgetSequencePosters()
})
const THEO = { id: '00000000-0000-4000-8000-000000000031', username: 'theo', displayName: 'Theo Nakamura' }
const ID = '10000000-0000-4000-8000-000000000009'
const seq = (hasPoster: boolean) => ({ kind: 'video', source: 'sequence', width: null, height: null, hasPoster, durationSeconds: 12 }) as const
const data = (extra: Partial<ReactionThumbData>): ReactionThumbData => ({ id: ID, body: 'Wow', likeCount: 0, reactor: THEO, creator: null, own: null, original: null, durationMs: 12000, ...extra })
const show = (d: ReactionThumbData, api: Partial<AppApi>) =>
  render(
    <AppApiProvider api={api as AppApi}>
      <ReactionThumbArt d={d} size="tile" field={V8_LIGHT_BLOCKS[0]} />
    </AppApiProvider>,
  )

describe('v8.3 Stacked reaction thumbnail: a sequenced video reaction', () => {
  it("shows its first clip's poster on the front card", async () => {
    const takeClipLinks = vi.fn(async () => ({ [`${ID}:1`]: { src: 's', poster: 'https://x/poster.jpg' } }))
    show(data({ sequence: seq(true) }), { takeClipLinks } as Partial<AppApi>)
    await waitFor(() => expect(screen.getByTestId('v8-reaction-picture').getAttribute('src')).toBe('https://x/poster.jpg'))
    expect(screen.getByTestId('v8-reaction-thumb').hasAttribute('data-has-own')).toBe(true)
    expect(takeClipLinks).toHaveBeenCalledWith([ID])
  })
  it('without a poster: the neutral video card, never the quote, and no read', () => {
    const takeClipLinks = vi.fn()
    show(data({ sequence: seq(false) }), { takeClipLinks } as Partial<AppApi>)
    expect(screen.getByTestId('v8-reaction-video-neutral')).toBeTruthy()
    expect(screen.queryByText('“Wow”')).toBeNull()
    expect(takeClipLinks).not.toHaveBeenCalled()
  })
  it('a words reaction keeps its quote', () => {
    show(data({}), {})
    expect(screen.getByText('“Wow”')).toBeTruthy()
  })
})
