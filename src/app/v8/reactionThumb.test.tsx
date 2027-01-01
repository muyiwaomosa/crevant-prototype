// @vitest-environment jsdom
// The reaction thumbnail (the corner frame: the reaction fills the tile, the original sits in its cut out corner). The
// reaction always has a picture when it is a video: a sequenced one shows its first clip's poster (reactionPoster.ts);
// without one, the neutral video card; a words reaction shows its words.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { AppApiProvider } from '../AppApiContext'
import type { AppApi, Features, Post, PostReaction } from '../api'
import { VideoProvider } from '../video'
import { ReactionThumbArt, thumbFromTake, type ReactionThumbData } from './reactionThumb'
import { forgetSequencePosters } from './reactionPoster'

afterEach(() => {
  cleanup()
  forgetSequencePosters()
})
const THEO = { id: '00000000-0000-4000-8000-000000000031', username: 'theo', displayName: 'Theo Nakamura' }
const MARCUS = { id: '00000000-0000-4000-8000-000000000032', username: 'marcus', displayName: 'Marcus Bell' }
const ID = '10000000-0000-4000-8000-000000000009'
const seq = (hasPoster: boolean) => ({ kind: 'video', source: 'sequence', width: null, height: null, hasPoster, durationSeconds: 12 }) as const
const data = (extra: Partial<ReactionThumbData>): ReactionThumbData => ({ id: ID, body: 'Wow', likeCount: 0, reactor: THEO, creator: null, own: null, original: null, durationMs: 12000, ...extra })
const show = (d: ReactionThumbData, api: Partial<AppApi>) =>
  render(
    <AppApiProvider api={{ features: async () => null, ...api } as AppApi}>
      <ReactionThumbArt d={d} size="tile" />
    </AppApiProvider>,
  )

describe('the reaction thumbnail: a sequenced video reaction', () => {
  it("shows its first clip's poster as the reaction", async () => {
    const takeClipLinks = vi.fn(async () => ({ [`${ID}:1`]: { src: 's', poster: 'https://x/poster.jpg' } }))
    show(data({ sequence: seq(true) }), { takeClipLinks } as Partial<AppApi>)
    await waitFor(() => expect(screen.getByTestId('v8-reaction-picture').getAttribute('src')).toBe('https://x/poster.jpg'))
    expect(screen.getByTestId('v8-reaction-thumb').hasAttribute('data-has-own')).toBe(true)
    expect(takeClipLinks).toHaveBeenCalledWith([ID])
  })
  it.each([true, false])("without a poster (the database says %s): its first clip's own frame, never a blank tile or the words", async (says) => {
    const takeClipLinks = vi.fn(async () => ({ [`${ID}:1`]: { src: '/c/seq.mp4', poster: null } }))
    show(data({ sequence: seq(says) }), { takeClipLinks } as Partial<AppApi>)
    expect((await screen.findByTestId('v8-reaction-frame')).getAttribute('src')).toBe('/c/seq.mp4#t=0.5')
    expect(screen.queryByText('Wow')).toBeNull()
    expect(takeClipLinks).toHaveBeenCalledTimes(1)
  })
  it('with no clip to show: the neutral video card, never the words', async () => {
    const takeClipLinks = vi.fn(async () => ({}))
    show(data({ sequence: seq(false) }), { takeClipLinks } as Partial<AppApi>)
    await waitFor(() => expect(takeClipLinks).toHaveBeenCalled())
    expect(screen.getByTestId('v8-reaction-video-neutral')).toBeTruthy()
    expect(screen.queryByTestId('v8-reaction-frame')).toBeNull()
    expect(screen.queryByText('Wow')).toBeNull()
  })
  it('a words reaction shows its words, without quote marks, and the original’s creator in the corner when it has no picture', () => {
    show(data({ creator: MARCUS }), {})
    expect(screen.getByText('Wow').closest('.v8rt-main')).toBeTruthy()
    expect(screen.getByTestId('v8-reaction-original').textContent).toBe('MB')
    // Decoration only: the link around it says who reacted to whom.
    expect(screen.getByTestId('v8-reaction-thumb').getAttribute('aria-hidden')).toBe('true')
  })
})

describe('the reaction thumbnail: a video without a poster shows its own frame', () => {
  const OWN = '10000000-0000-4000-8000-000000000010'
  const ORIG = '10000000-0000-4000-8000-000000000011'
  const vid = (id: string, poster: boolean) => ({ id, author: THEO, body: '', media: { kind: 'video', width: 720, height: 1280, description: null, durationMs: 12000, poster } }) as unknown as Post
  const showWithVideo = (d: ReactionThumbData, links: Record<string, { src: string; poster: string | null }>) =>
    render(
      <AppApiProvider api={{ features: async () => null, videoStatus: async () => null, videoLinks: async (ids: string[]) => Object.fromEntries(ids.filter((i) => links[i]).map((i) => [i, links[i]])) } as unknown as AppApi}>
        <VideoProvider>
          <ReactionThumbArt d={d} size="tile" />
        </VideoProvider>
      </AppApiProvider>,
    )

  it("the reaction's own poster-less video: the still frame in the tile (muted, inline, metadata only, never playing)", async () => {
    showWithVideo(data({ own: vid(OWN, false) }), { [OWN]: { src: '/v/own.mp4', poster: null } })
    // The links resolve after the first render: wait for the frame itself.
    const frame = (await screen.findByTestId('v8-reaction-frame')) as HTMLVideoElement
    expect(frame.closest('.v8rt-main')).toBeTruthy()
    expect(frame.getAttribute('src')).toBe('/v/own.mp4#t=0.5')
    expect(frame.muted).toBe(true)
    expect(frame.autoplay).toBe(false)
    expect(frame.controls).toBe(false)
    expect(frame.getAttribute('preload')).toBe('metadata')
    expect(frame.hasAttribute('playsinline')).toBe(true)
    expect(frame.getAttribute('aria-hidden')).toBe('true')
    expect(screen.queryByText('Wow')).toBeNull()
  })
  it("the original's poster-less video: the still frame in the corner", async () => {
    showWithVideo(data({ original: vid(ORIG, false) }), { [ORIG]: { src: '/v/orig.mp4', poster: null } })
    const frame = await screen.findByTestId('v8-reaction-frame')
    expect(frame.closest('.v8rt-corner')).toBeTruthy()
    expect(frame.getAttribute('src')).toBe('/v/orig.mp4#t=0.5')
  })
  it('with a poster: the poster picture, no frame', async () => {
    showWithVideo(data({ own: vid(OWN, true) }), { [OWN]: { src: '/v/own.mp4', poster: '/p/own.jpg' } })
    expect((await screen.findByTestId('v8-reaction-picture')).getAttribute('src')).toBe('/p/own.jpg')
    expect(screen.queryByTestId('v8-reaction-frame')).toBeNull()
  })
  it('a failed frame falls back to the navy video card; the reaction stays', async () => {
    showWithVideo(data({ own: vid(OWN, false) }), { [OWN]: { src: '/v/own.mp4', poster: null } })
    const frame = await screen.findByTestId('v8-reaction-frame')
    fireEvent.error(frame)
    await waitFor(() => expect(screen.queryByTestId('v8-reaction-frame')).toBeNull())
    expect(screen.getByTestId('v8-reaction-video-neutral').closest('.v8rt-main')).toBeTruthy()
    expect(screen.getByTestId('v8-reaction-thumb')).toBeTruthy()
  })
})

describe('a recorded video reaction in the grids (founder, Dec 27) shows its clip, not its words', () => {
  // A take_v2 recorded reaction: its video is stored as take clips, so the post has no media of its own and
  // app_post_reactions says nothing of it (thumbFromTake).
  const ORIG = '10000000-0000-4000-8000-000000000021'
  const take = { id: ID, author: THEO, body: 'Such a cutie', likeCount: 3, media: null } as unknown as Post
  const reaction = { state: 'available', originalCreator: THEO, original: { id: ORIG, author: THEO, body: 'Hi', media: null } } as unknown as PostReaction
  const on = { takeSequencing: true } as unknown as Features
  const showTake = (api: Partial<AppApi>, features: Features | null = on) =>
    render(
      <AppApiProvider api={{ features: async () => features, videoStatus: async () => null, videoLinks: async () => ({}), ...api } as unknown as AppApi}>
        <VideoProvider>
          <ReactionThumbArt d={thumbFromTake(take, reaction)} size="tile" />
        </VideoProvider>
      </AppApiProvider>,
    )

  it("its first clip's poster fills the tile, never the words", async () => {
    const takeClipLinks = vi.fn(async () => ({ [`${ID}:1`]: { src: '/c/1.mp4', poster: '/p/1.jpg' }, [`${ID}:2`]: { src: '/c/2.mp4', poster: '/p/2.jpg' } }))
    showTake({ takeClipLinks })
    const pic = await screen.findByTestId('v8-reaction-picture')
    expect(pic.getAttribute('src')).toBe('/p/1.jpg')
    expect(pic.closest('.v8rt-main')).toBeTruthy()
    expect(screen.queryByText('Such a cutie')).toBeNull()
    expect(screen.getByTestId('v8-reaction-thumb').hasAttribute('data-has-own')).toBe(true)
    expect(takeClipLinks).toHaveBeenCalledTimes(1)
    expect(takeClipLinks).toHaveBeenCalledWith([ID])
  })
  it("without a poster: the first clip's own still frame in the tile", async () => {
    showTake({ takeClipLinks: vi.fn(async () => ({ [`${ID}:1`]: { src: '/c/1.mp4', poster: null } })) })
    const frame = await screen.findByTestId('v8-reaction-frame')
    expect(frame.closest('.v8rt-main')).toBeTruthy()
    expect(frame.getAttribute('src')).toBe('/c/1.mp4#t=0.5')
    expect(screen.queryByText('Such a cutie')).toBeNull()
  })
  it('a true words reaction (no clips) keeps the words card', async () => {
    const takeClipLinks = vi.fn(async () => ({}))
    showTake({ takeClipLinks })
    await waitFor(() => expect(takeClipLinks).toHaveBeenCalled())
    expect(await screen.findByText('Such a cutie')).toBeTruthy()
    expect(screen.queryByTestId('v8-reaction-picture')).toBeNull()
    expect(screen.queryByTestId('v8-reaction-video-neutral')).toBeNull()
  })
  it('with take_sequencing off nothing is asked and the words card stays', async () => {
    const takeClipLinks = vi.fn(async () => ({}))
    showTake({ takeClipLinks }, null)
    expect(await screen.findByText('Such a cutie')).toBeTruthy()
    await new Promise((r) => setTimeout(r, 20))
    expect(takeClipLinks).not.toHaveBeenCalled()
  })
})
