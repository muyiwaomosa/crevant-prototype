// @vitest-environment jsdom
// SP-PRODUCT-005B2 (reaction_identity): a reaction post is recognisable without opening it (the identity line heads the
// card, the original sits in the signature frame and is labelled Original), every kind of reaction is laid out the same
// way, the players label both pictures and keep their controls discoverable, playback holds together while either video
// waits, the 50/50 Split indicator shows only while live_points is on, and the publish step says how creator points are
// shared under the active engine. Off, everything is exactly as before.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import type { ReactNode } from 'react'
import type { AppApi, Features, Post, PostMeta, PostReactionInfo, ReactionOriginal, TakePiece } from './api'
import { AppApiProvider } from './AppApiContext'
import { PostMetaProvider } from './content'
import { PostItem } from './components'
import { ToastProvider } from '../components/ui'
import { ReactionPlayer, WrittenReactionPlayer } from './reactionPlayer'
import { reactionTimeline } from './reactionTimeline'
import { UploadReaction, WriteReaction } from './reactionFlow'
import { TakeSequenceEditor } from './takeSequenceEditor'
import { POINTS_NOTE_PILOT, pointsNoteLive, resetReactionTipForTests } from './reactionIcon'

vi.mock('./videoPrep', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./videoPrep')>()),
  prepareAndUpload: vi.fn(async () => ({ uploadId: 'u1' })),
}))

beforeEach(() => {
  window.localStorage.clear()
  resetReactionTipForTests()
  HTMLMediaElement.prototype.play = vi.fn(() => Promise.resolve()) as unknown as HTMLMediaElement['play']
  HTMLMediaElement.prototype.pause = vi.fn()
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

const features = (over: Partial<Features>) =>
  vi.fn(async () => ({ ads: true, sharing: true, videoPosts: false, videoPlayback: true, photos: false, rewards: true, ...over }) as Features)

function show(over: Partial<AppApi>, node: ReactNode) {
  // Anything else the card asks for answers empty, so only what is under test matters.
  const api = new Proxy(over, {
    get: (t, k: string) => (k in t ? t[k as keyof AppApi] : async () => null),
  }) as AppApi
  return render(
    <MemoryRouter initialEntries={['/app']}>
      <AppApiProvider api={api}>
        <ToastProvider>
          <PostMetaProvider>
            <Routes>
              <Route path="*" element={node} />
            </Routes>
          </PostMetaProvider>
        </ToastProvider>
      </AppApiProvider>
    </MemoryRouter>,
  )
}

const O = '11111111-1111-4111-8111-111111111111'
const T = '22222222-2222-4222-8222-222222222222'
const grace = { id: 'g1', username: 'grace', displayName: 'Grace Ade' }
const rosa = { id: 'r1', username: 'rosa', displayName: 'Rosa Diaz' }
const post = (id: string, over: Partial<Post> = {}): Post => ({
  id,
  author: rosa,
  body: 'My take on it',
  createdAt: '2026-12-12T10:00:00Z',
  likeCount: 0,
  commentCount: 0,
  likedByMe: false,
  authorInMyClique: false,
  isMine: false,
  ...over,
})
const info = (over: Partial<PostReactionInfo>): PostReactionInfo => ({ takes: 0, takeAllowed: false, reaction: null, ...over })
const meta = () => ({ repostedByMe: false, repostCount: 0, savedByMe: false }) as unknown as PostMeta
const textOriginal: ReactionOriginal = { id: O, author: grace, body: 'The original', createdAt: '2026-12-11T10:00:00Z', media: null }
const videoOriginal: ReactionOriginal = {
  ...textOriginal,
  media: { kind: 'video', width: 720, height: 1280, description: null, durationMs: 60_000, poster: false },
}
const piece = (over: Partial<TakePiece>): TakePiece => ({ position: 0, placement: 'alongside', atMs: 0, text: null, clip: true, durationMs: 4000, ...over })

function cardApi(f: Partial<Features>, reaction: PostReactionInfo['reaction'] = { state: 'available', originalCreator: grace, original: textOriginal }, pieces?: TakePiece[]) {
  return {
    features: features({ reactions: true, reactionsAvailable: true, ...f }),
    postReactions: vi.fn(async (ids: string[]) => Object.fromEntries(ids.map((id) => [id, id === T ? info({ reaction }) : info({ takeAllowed: true })]))),
    postMeta: vi.fn(async (ids: string[]) => Object.fromEntries(ids.map((id) => [id, meta()]))),
    takeSegments: vi.fn(async (ids: string[]): Promise<Record<string, TakePiece[]>> => (pieces ? Object.fromEntries(ids.map((id) => [id, pieces])) : {})),
    takeClipLinks: vi.fn(async () => ({})),
    repost: vi.fn(async () => undefined),
  }
}

describe('005B2: a reaction is recognised without opening it', () => {
  it('switch off: no identity line at the top, no signature frame, the original card as today with its own edge', async () => {
    show(cardApi({}), <PostItem post={post(T)} />)
    const original = await screen.findByTestId('reaction-original')
    expect(screen.getByTestId('reaction-attribution').textContent).toContain('A reaction to a post by Grace Ade')
    expect(screen.queryByTestId('reaction-identity')).toBeNull()
    expect(screen.queryByTestId('reaction-signature-frame')).toBeNull()
    expect(screen.queryByTestId('reaction-original-label')).toBeNull()
    expect(original.className.split(/\s+/)).toEqual(expect.arrayContaining(['rounded-media', 'border', 'border-card-edge', 'bg-paper']))
    expect(original.dataset.framed).toBeUndefined()
  })

  it('switch on: "Rosa reacted to Grace" heads the card, above the byline, once; the original is in the signature frame, labelled Original', async () => {
    show(cardApi({ reactionIdentity: true }), <PostItem post={post(T)} />)
    const line = await screen.findByTestId('reaction-identity')
    const article = screen.getByRole('article', { name: 'Post by Rosa Diaz' })
    const byline = article.querySelector('header')!
    // The identity line comes before the byline, and is not repeated beside the original.
    expect(line.compareDocumentPosition(byline) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(screen.getAllByTestId('reaction-identity')).toHaveLength(1)
    expect(line.textContent).toContain('Rosa Diaz reacted to Grace Ade')
    expect(within(line).getByRole('link', { name: 'Rosa Diaz' }).getAttribute('href')).toBe('/app/u/rosa')
    expect(within(line).getByRole('link', { name: 'Grace Ade' }).getAttribute('href')).toBe('/app/u/grace')
    // Cobalt for the reaction, seafoam for the original.
    expect(within(line).getByTestId('reaction-label').className).toMatch(/text-nav-active-fg/)
    const frame = screen.getByTestId('reaction-signature-frame')
    const original = within(frame).getByTestId('reaction-original')
    expect(original.dataset.framed).toBe('true')
    expect(original.className).not.toMatch(/border-card-edge/)
    const label = within(original).getByTestId('reaction-original-label')
    expect(label.textContent).toBe('Original')
    expect(label.className).toMatch(/text-accent-2-text/)
    // The link still opens the original and is named from what it shows.
    expect(original.getAttribute('href')).toBe(`/app/post/${O}`)
    expect(original.textContent).toContain('Original post: OriginalGrace Ade')
    expect(screen.queryByTestId('reaction-attribution')).toBeNull()
  })

  it('switch on: an ordinary post has no identity line and no frame', async () => {
    show(cardApi({ reactionIdentity: true }), <PostItem post={post(O, { author: grace })} />)
    await screen.findByTestId('react-icon')
    expect(screen.queryByTestId('reaction-identity')).toBeNull()
    expect(screen.queryByTestId('reaction-signature-frame')).toBeNull()
  })

  it('switch on: an original that is gone still sits in the frame, with its creator named in the identity line', async () => {
    show(cardApi({ reactionIdentity: true }, { state: 'removed', originalCreator: grace, original: null }), <PostItem post={post(T)} />)
    const frame = await screen.findByTestId('reaction-signature-frame')
    expect(within(frame).getByTestId('reaction-original-gone').textContent).toBe('The original post is no longer available.')
    expect(screen.getByTestId('reaction-identity').textContent).toContain('Rosa Diaz reacted to Grace Ade')
  })
})

describe('005B2: the same layout for video, written, photo and sequenced reactions', () => {
  const kinds: Array<[string, Partial<Features>, Partial<Post>, PostReactionInfo['reaction'], TakePiece[] | undefined, string]> = [
    ['written', {}, {}, { state: 'available', originalCreator: grace, original: textOriginal }, undefined, 'reaction-original'],
    [
      'photo',
      { photos: true },
      { media: { kind: 'photo', width: 800, height: 600, description: 'A loaf' } as Post['media'] },
      { state: 'available', originalCreator: grace, original: textOriginal },
      undefined,
      'reaction-original',
    ],
    [
      'video (one clip)',
      { videoPosts: true },
      { media: { kind: 'video', width: 720, height: 1280, description: null, durationMs: 9000, poster: false } as Post['media'] },
      { state: 'available', originalCreator: grace, original: videoOriginal },
      undefined,
      'reaction-original',
    ],
    ['sequenced', { takeSequencing: true }, {}, { state: 'available', originalCreator: grace, original: videoOriginal }, [piece({ placement: 'before', atMs: null, clip: false, text: 'First', durationMs: null }), piece({ position: 1 })], 'sequenced-take'],
    ['recorded (synced player)', { takeSequencing: true, takeV2: true }, {}, { state: 'available', originalCreator: grace, original: videoOriginal }, [piece({})], 'recorded-reaction'],
    [
      'written at a moment (synced player)',
      { takeSequencing: true, takeV2: true },
      {},
      { state: 'available', originalCreator: grace, original: videoOriginal },
      [piece({ clip: false, text: 'Here!', atMs: 12_000, durationMs: null })],
      'written-reaction',
    ],
  ]
  for (const [name, f, over, reaction, pieces, inner] of kinds) {
    it(`${name}: identity line on top, then the reaction, then the original in the signature frame`, async () => {
      show(cardApi({ reactionIdentity: true, ...f }, reaction, pieces), <PostItem post={post(T, over)} />)
      const frame = await screen.findByTestId('reaction-signature-frame')
      await waitFor(() => expect(within(frame).getByTestId(inner)).toBeTruthy())
      expect(screen.getAllByTestId('reaction-signature-frame')).toHaveLength(1)
      const line = screen.getByTestId('reaction-identity')
      expect(line.textContent).toContain('Rosa Diaz reacted to Grace Ade')
      expect(line.compareDocumentPosition(frame) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
      // Never a points claim while live_points is off.
      expect(screen.getByRole('article').textContent ?? '').not.toMatch(/50\s*\/\s*50|creator points/i)
      cleanup()
      // Off: the same reaction exactly as before.
      show(cardApi(f, reaction, pieces), <PostItem post={post(T, over)} />)
      await waitFor(() => expect(screen.getByTestId(inner)).toBeTruthy())
      expect(screen.queryByTestId('reaction-signature-frame')).toBeNull()
      expect(screen.queryByTestId('reaction-identity')).toBeNull()
    })
  }
})

describe('005B2: the 50/50 Split indicator follows the active engine', () => {
  it('live_points off (today): no split badge and no split wording anywhere on the card', async () => {
    show(cardApi({ reactionIdentity: true }), <PostItem post={post(T)} />)
    await screen.findByTestId('reaction-identity')
    await new Promise((r) => setTimeout(r, 20))
    expect(screen.queryByTestId('reaction-split-badge')).toBeNull()
    expect(screen.getByRole('article').textContent ?? '').not.toMatch(/50\s*\/\s*50|split|points/i)
  })

  it('live_points on: a subtle "50/50" beside the Reaction label, named in full for screen readers', async () => {
    show(cardApi({ reactionIdentity: true, livePoints: true }), <PostItem post={post(T)} />)
    const badge = await screen.findByTestId('reaction-split-badge')
    expect(screen.getByTestId('reaction-identity').contains(badge)).toBe(true)
    expect(badge.textContent).toContain('50/50')
    expect(badge.querySelector('.sr-only')?.textContent).toBe('Split 50/50: eligible creator points from this reaction are shared between Rosa Diaz and Grace Ade')
    expect(badge.getAttribute('title')).toMatch(/^Split 50\/50/)
    expect(badge.className).toMatch(/text-caption/)
  })

  it('live_points on but the original is gone: no 50/50 (the split no longer applies)', async () => {
    show(cardApi({ reactionIdentity: true, livePoints: true }, { state: 'removed', originalCreator: grace, original: null }), <PostItem post={post(T)} />)
    await screen.findByTestId('reaction-identity')
    expect(screen.queryByTestId('reaction-split-badge')).toBeNull()
  })

  it('live_points on but reaction_identity off: nothing changes', async () => {
    show(cardApi({ livePoints: true }), <PostItem post={post(T)} />)
    await screen.findByTestId('reaction-attribution')
    expect(screen.queryByTestId('reaction-split-badge')).toBeNull()
  })
})

describe('005B1.3: the reaction action is the same on Home, Discover, Profile and the post page; Repost stays one tap', () => {
  it('a list card (Home, Discover, Profile) and the post page carry the same React icon in the action row', async () => {
    const seen: string[] = []
    for (const linkToPost of [true, false]) {
      show(cardApi({ reactionIdentity: true }), <PostItem post={post(O, { author: grace })} linkToPost={linkToPost} />)
      const icon = await screen.findByRole('link', { name: 'React' })
      expect(screen.getByTestId('post-actions').contains(icon)).toBe(true)
      seen.push(`${icon.getAttribute('href')}|${icon.className}|${icon.getAttribute('title')}`)
      cleanup()
    }
    expect(seen[0]).toBe(seen[1])
  })

  it('Discover previews: a reaction carries the reaction mark and says it is a reaction; off, unchanged and nothing is read', async () => {
    const on = cardApi({ reactionIdentity: true })
    show(on, <PostItem post={post(T)} size="preview" />)
    const mark = await screen.findByTestId('preview-reaction-mark')
    expect(mark.getAttribute('aria-hidden')).toBe('true')
    expect(within(mark).getByTestId('splitpost-reaction-icon')).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Open reaction by Rosa Diaz' })).toBeTruthy()
    cleanup()
    show(cardApi({ reactionIdentity: true }), <PostItem post={post(O, { author: grace })} size="preview" />)
    await new Promise((r) => setTimeout(r, 60))
    expect(screen.queryByTestId('preview-reaction-mark')).toBeNull()
    expect(screen.getByRole('link', { name: 'Open post by Grace Ade' })).toBeTruthy()
    cleanup()
    const off = cardApi({})
    show(off, <PostItem post={post(T)} size="preview" />)
    await waitFor(() => expect(off.features).toHaveBeenCalled())
    await new Promise((r) => setTimeout(r, 60))
    expect(screen.queryByTestId('preview-reaction-mark')).toBeNull()
    expect(off.postReactions).not.toHaveBeenCalled()
  })

  it('switch on: Repost is still one tap (no menu, no sheet), beside the React icon', async () => {
    const api = cardApi({ reactionIdentity: true })
    show(api, <PostItem post={post(O, { author: grace })} />)
    await screen.findByTestId('react-icon')
    const repost = await screen.findByRole('button', { name: 'Repost' })
    await waitFor(() => expect((repost as HTMLButtonElement).disabled).toBe(false))
    fireEvent.click(repost)
    await waitFor(() => expect(api.repost).toHaveBeenCalledWith(O))
    expect(api.repost).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('menu')).toBeNull()
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})

describe('005B2: the players say who is who and keep their controls discoverable', () => {
  const timeline = reactionTimeline(
    [
      { placement: 'alongside', atMs: 12_000, durationMs: 5000 },
      { placement: 'after', atMs: null, durationMs: 3000 },
    ],
    60_000,
  )
  const label = "Rosa Diaz's reaction to Grace Ade's video"
  function renderPlayer(identity: boolean, reactor: string | null = 'Rosa Diaz') {
    const reactorName = reactor ?? undefined
    render(
      <ReactionPlayer
        clips={['https://x.test/a.mp4', 'https://x.test/b.mp4']}
        timeline={timeline}
        original={{ kind: 'video', src: 'https://x.test/o.mp4', poster: null, durationMs: 60_000 }}
        creditName="Grace Ade"
        reactorName={reactorName}
        label={label}
        identity={identity}
      />,
    )
    const player = screen.getByRole('region', { name: label })
    const orig = within(player).getByTestId('reaction-original-video') as HTMLVideoElement
    let at = 0
    Object.defineProperty(orig, 'currentTime', { get: () => at, set: (v: number) => (at = v), configurable: true })
    const clips = within(player).getAllByTestId('reaction-clip') as HTMLVideoElement[]
    const clipAt = clips.map(() => 0)
    clips.forEach((c, k) => Object.defineProperty(c, 'currentTime', { get: () => clipAt[k], set: (v: number) => (clipAt[k] = v), configurable: true }))
    return { player, orig, clips, origAt: () => at, setOrig: (v: number) => (at = v), clipAt }
  }
  const play = () => HTMLMediaElement.prototype.play as unknown as ReturnType<typeof vi.fn>
  const pause = () => HTMLMediaElement.prototype.pause as unknown as ReturnType<typeof vi.fn>

  it('off: as before (scrim credit, no reaction label, Move hidden until hover or focus, no tooltips)', () => {
    const { player } = renderPlayer(false)
    expect(within(player).getByTestId('reaction-original-credit').className).toMatch(/bg-scrim/)
    expect(within(player).queryByTestId('reaction-own-credit')).toBeNull()
    expect(within(player).queryByTestId('reaction-swap-mark')).toBeNull()
    const move = within(player).getByTestId('reaction-move')
    expect(move.className).toMatch(/\bopacity-0\b/)
    expect(move.getAttribute('title')).toBeNull()
    expect(within(player).getByTestId('reaction-swap').getAttribute('title')).toBeNull()
    expect(within(player).getByTestId('reaction-expand').className).not.toMatch(/focus-visible:outline-accent-edge/)
  })

  it('on: the original in seafoam ("Original · Grace"), the reaction in cobalt ("Rosa Diaz" small, "Reaction · Rosa Diaz" large), and they follow a swap', () => {
    const { player } = renderPlayer(true)
    const credit = within(player).getByTestId('reaction-original-credit')
    expect(credit.textContent).toBe('Original · Grace Ade')
    expect(credit.className).toMatch(/bg-accent-2/)
    const own = within(player).getByTestId('reaction-own-credit')
    expect(own.textContent).toBe('Rosa Diaz')
    expect(own.dataset.side).toBe('small')
    expect(own.className).toMatch(/bg-accent-fill/)
    expect(within(player).getByTestId('reaction-own').contains(own)).toBe(true)
    fireEvent.click(within(player).getByRole('button', { name: "Show Rosa Diaz's reaction larger" }))
    expect(player.dataset.primary).toBe('reaction')
    expect(within(player).getByTestId('reaction-own-credit').textContent).toBe('Reaction · Rosa Diaz')
    expect(within(player).getByTestId('reaction-own-credit').dataset.side).toBe('left')
    // With the small window on the left, the large label moves right, clear of it.
    fireEvent.click(within(player).getByRole('button', { name: "Move Grace Ade's video" }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Move to top left' }))
    expect(within(player).getByTestId('reaction-own-credit').dataset.side).toBe('right')
  })

  it('on, in a preview (no reactor named): the reaction is labelled "Your reaction"', () => {
    const { player } = renderPlayer(true, null)
    expect(within(player).getByTestId('reaction-own-credit').textContent).toBe('Your reaction')
  })

  it('on: swap, move and full screen are visible, labelled, 44px, with tooltips and focus rings; keyboard works', () => {
    const { player } = renderPlayer(true)
    const swap = within(player).getByRole('button', { name: "Show Rosa Diaz's reaction larger" })
    expect(swap.getAttribute('title')).toBe("Show Rosa Diaz's reaction larger")
    expect(within(player).getByTestId('reaction-swap-mark').getAttribute('aria-hidden')).toBe('true')
    const move = within(player).getByRole('button', { name: "Move Rosa Diaz's reaction" })
    expect(move.className).not.toMatch(/\bopacity-0\b/)
    expect(move.className.split(/\s+/)).toContain('size-11')
    expect(move.dataset.visible).toBe('')
    expect(move.getAttribute('title')).toBe("Move Rosa Diaz's reaction")
    const expand = within(player).getByRole('button', { name: 'Full screen' })
    expect(expand.getAttribute('title')).toBe('Full screen')
    for (const b of [expand, within(player).getByTestId('reaction-toggle')]) {
      expect(b.className.split(/\s+/)).toEqual(expect.arrayContaining(['size-11', 'focus-visible:outline-accent-edge']))
    }
    // The keyboard: Move opens its menu with focus on the first corner; Enter on a corner moves it.
    move.focus()
    fireEvent.click(move)
    const items = within(screen.getByRole('menu', { name: "Move Rosa Diaz's reaction" })).getAllByRole('menuitem')
    expect(document.activeElement).toBe(items[0])
    fireEvent.click(items[0])
    expect(player.dataset.corner).toBe('top-left')
    expect(document.activeElement).toBe(move)
    // Swap from the keyboard (a button: Enter and Space press it).
    swap.focus()
    fireEvent.click(swap)
    expect(player.dataset.primary).toBe('reaction')
    fireEvent.click(expand)
    expect(player.getAttribute('role')).toBe('dialog')
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(player.dataset.expanded).toBeUndefined()
  })

  it('in sync: a clip drifting from the original puts the original back on the reaction clock; a small drift is left alone', async () => {
    const { player, orig, clips, origAt, setOrig, clipAt } = renderPlayer(true)
    fireEvent.click(within(player).getByRole('button', { name: `Play ${label}` }))
    await waitFor(() => expect(player.dataset.state).toBe('playing'))
    expect(origAt()).toBe(12)
    // 3 s into the reaction the original should be at 0:15; it is at 0:15.2 (within 400 ms): no seek.
    clipAt[0] = 3
    setOrig(15.2)
    fireEvent.timeUpdate(clips[0])
    expect(origAt()).toBe(15.2)
    expect(within(player).getByTestId('reaction-scrubber').getAttribute('aria-valuetext')).toBe('3 seconds of 8 seconds')
    // It fell behind to 0:14 (1 s out): it is put back at 0:15, still playing.
    play().mockClear()
    setOrig(14)
    fireEvent.timeUpdate(clips[0])
    expect(origAt()).toBe(15)
    expect(play().mock.contexts).toContain(orig)
  })

  it('on: while the reaction clip waits for data the original holds, and both go on together', async () => {
    const { player, orig, clips, origAt, setOrig, clipAt } = renderPlayer(true)
    fireEvent.click(within(player).getByRole('button', { name: `Play ${label}` }))
    await waitFor(() => expect(player.dataset.state).toBe('playing'))
    pause().mockClear()
    fireEvent(clips[0], new Event('waiting'))
    expect(pause().mock.contexts).toContain(orig)
    // The original ran on to 0:16 while the clip stalled at 2 s: when the clip plays again the original rejoins at 0:14.
    clipAt[0] = 2
    fireEvent.timeUpdate(clips[0])
    setOrig(16)
    play().mockClear()
    fireEvent(clips[0], new Event('playing'))
    expect(origAt()).toBe(14)
    expect(play().mock.contexts).toContain(orig)
  })

  it('on: while the original waits for data the reaction clip holds, then plays on with it', async () => {
    const { player, orig, clips } = renderPlayer(true)
    fireEvent.click(within(player).getByRole('button', { name: `Play ${label}` }))
    await waitFor(() => expect(player.dataset.state).toBe('playing'))
    pause().mockClear()
    fireEvent(orig, new Event('waiting'))
    expect(pause().mock.contexts).toContain(clips[0])
    Object.defineProperty(clips[0], 'paused', { value: true, configurable: true })
    play().mockClear()
    fireEvent(orig, new Event('playing'))
    expect(play().mock.contexts).toContain(clips[0])
    expect(player.dataset.state).toBe('playing')
  })

  it('off: the waiting events change nothing (as before)', async () => {
    const { player, orig, clips } = renderPlayer(false)
    fireEvent.click(within(player).getByRole('button', { name: `Play ${label}` }))
    await waitFor(() => expect(player.dataset.state).toBe('playing'))
    pause().mockClear()
    fireEvent(clips[0], new Event('waiting'))
    fireEvent(orig, new Event('waiting'))
    expect(pause()).not.toHaveBeenCalled()
  })

  it('the written player: on, seafoam original label, cobalt author on the words, and full screen; off, as before', async () => {
    const props = {
      original: { kind: 'video' as const, src: 'https://x.test/o.mp4', poster: null, durationMs: 60_000 },
      text: 'Watch this bit',
      atMs: 0,
      reactorName: 'Rosa Diaz',
      creditName: 'Grace Ade',
      label: "Rosa Diaz's reaction to Grace Ade's video",
    }
    render(<WrittenReactionPlayer {...props} />)
    let player = screen.getByRole('region', { name: props.label })
    expect(within(player).getByTestId('written-reaction-credit').className).toMatch(/bg-scrim/)
    expect(within(player).queryByRole('button', { name: 'Full screen' })).toBeNull()
    fireEvent.click(within(player).getByRole('button', { name: `Play ${props.label}` }))
    expect(within(player).queryByTestId('written-reaction-author')).toBeNull()
    cleanup()
    render(<WrittenReactionPlayer {...props} identity />)
    player = screen.getByRole('region', { name: props.label })
    expect(within(player).getByTestId('written-reaction-credit').className).toMatch(/bg-accent-2/)
    fireEvent.click(within(player).getByRole('button', { name: `Play ${props.label}` }))
    expect(within(player).getByTestId('written-reaction-author').textContent).toBe('Rosa Diaz')
    const expand = within(player).getByRole('button', { name: 'Full screen' })
    expect(expand.className.split(/\s+/)).toContain('size-11')
    fireEvent.click(expand)
    expect(player.getAttribute('role')).toBe('dialog')
    expect(document.activeElement).toBe(expand)
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(player.dataset.expanded).toBeUndefined()
  })
})

describe('005B2: before publishing, how eligible creator points are shared (the active engine)', () => {
  const flowApi = (f: Partial<Features>) =>
    ({
      features: features(f),
      createReaction: vi.fn(async () => 'take-1'),
      createSequencedReaction: vi.fn(async () => 'take-2'),
    }) as unknown as Partial<AppApi>

  it('reaction_identity off: no note, Share reaction as before', async () => {
    const api = flowApi({})
    show(api, <WriteReaction original={textOriginal} options={{ joining: true }} onShared={vi.fn()} onCancel={vi.fn()} />)
    await waitFor(() => expect(api.features).toHaveBeenCalled())
    await new Promise((r) => setTimeout(r, 20))
    expect(screen.queryByTestId('reaction-points-note')).toBeNull()
    expect(screen.getByRole('button', { name: 'Share reaction' }).getAttribute('aria-describedby')).toBeNull()
  })

  it('today (live_points off): reactions earn no creator points; viewers earn for qualified views; no split implied', async () => {
    show(flowApi({ reactionIdentity: true }), <WriteReaction original={textOriginal} options={{ joining: true }} onShared={vi.fn()} onCancel={vi.fn()} />)
    const note = await screen.findByTestId('reaction-points-note')
    expect(note.textContent).toBe(POINTS_NOTE_PILOT)
    expect(note.textContent).not.toMatch(/50|split|shared/i)
    expect(note.dataset.engine).toBe('pilot')
    // Read with Share reaction, as its description.
    const share = screen.getByRole('button', { name: 'Share reaction' })
    expect(share.getAttribute('aria-describedby')).toBe(note.id)
    // Short: two sentences at most.
    expect(note.textContent!.split('. ').length).toBeLessThanOrEqual(2)
  })

  it('live_points on: 50/50 with the original creator, 100% to you if the original or their account is voluntarily deleted', async () => {
    show(flowApi({ reactionIdentity: true, livePoints: true }), <WriteReaction original={textOriginal} options={{ joining: true }} onShared={vi.fn()} onCancel={vi.fn()} />)
    const note = await screen.findByTestId('reaction-points-note')
    expect(note.textContent).toBe(pointsNoteLive('Grace Ade'))
    expect(note.textContent).toBe(
      "Future eligible creator points from this reaction are shared 50/50 between you and Grace, or 100% to you if the original or Grace's account is voluntarily deleted.",
    )
    expect(note.dataset.engine).toBe('live_points')
  })

  it('Upload shows the same note above Share reaction, and its preview labels both pictures', async () => {
    vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => undefined)
    show(flowApi({ reactionIdentity: true }), <UploadReaction original={videoOriginal} options={{ joining: true }} onShared={vi.fn()} onCancel={vi.fn()} measure={async () => 20_000} />)
    fireEvent.change(screen.getByTestId('reaction-upload-input'), { target: { files: [new File(['v'], 'mine.mp4', { type: 'video/mp4' })] } })
    const note = await screen.findByTestId('reaction-points-note')
    expect(note.textContent).toBe(POINTS_NOTE_PILOT)
    const share = screen.getByRole('button', { name: 'Share reaction' })
    expect(note.compareDocumentPosition(share) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    await waitFor(() => expect(screen.getByTestId('reaction-own-credit').textContent).toBe('Your reaction'))
  })
})

describe('B3 audit: @ suggestions in the reaction text boxes', () => {
  const mentionApi = () =>
    ({
      features: features({ mentions: true }),
      mentionSuggestions: vi.fn(async (q: string) => [{ id: 'u-mia', username: 'mia', displayName: 'Mia Chen', connected: true }].filter((m) => m.username.startsWith(q))),
      createReaction: vi.fn(async () => 'take-1'),
    }) as unknown as Partial<AppApi> & { mentionSuggestions: ReturnType<typeof vi.fn> }

  async function choose(box: HTMLTextAreaElement, typed: string) {
    fireEvent.change(box, { target: { value: typed, selectionStart: typed.length, selectionEnd: typed.length } })
    const list = await screen.findByRole('listbox', { name: 'People to mention' })
    fireEvent.click(within(list).getAllByRole('option')[0].querySelector('button')!)
    await waitFor(() => expect(screen.queryByRole('listbox', { name: 'People to mention' })).toBeNull())
  }

  it('a written reaction: @ offers people and puts the handle in place', async () => {
    const api = mentionApi()
    show(api, <WriteReaction original={textOriginal} options={{ joining: true }} onShared={vi.fn()} onCancel={vi.fn()} />)
    await waitFor(() => expect(api.features).toHaveBeenCalled())
    const box = screen.getByLabelText('Your reaction') as HTMLTextAreaElement
    await choose(box, 'So true @mi')
    expect(api.mentionSuggestions).toHaveBeenLastCalledWith('mi')
    expect(box.value).toBe('So true @mia ')
    fireEvent.click(screen.getByRole('button', { name: 'Share reaction' }))
    await waitFor(() => expect(api.createReaction).toHaveBeenCalled())
    expect((api.createReaction as ReturnType<typeof vi.fn>).mock.calls[0][1]).toBe('So true @mia')
  })

  it('a reaction caption (Upload): @ offers people', async () => {
    vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => undefined)
    const api = mentionApi()
    show(api, <UploadReaction original={videoOriginal} options={{ joining: false }} onShared={vi.fn()} onCancel={vi.fn()} measure={async () => 20_000} />)
    fireEvent.change(screen.getByTestId('reaction-upload-input'), { target: { files: [new File(['v'], 'mine.mp4', { type: 'video/mp4' })] } })
    const box = (await screen.findByLabelText('Caption (optional)')) as HTMLTextAreaElement
    await choose(box, 'With @m')
    expect(box.value).toBe('With @mia ')
  })

  it('a sequenced reaction caption: @ offers people', async () => {
    const api = mentionApi()
    show(api, <TakeSequenceEditor original={videoOriginal} videos={false} camera={false} onLive={vi.fn()} />)
    await waitFor(() => expect(api.features).toHaveBeenCalled())
    const box = screen.getByTestId('seq-caption') as HTMLTextAreaElement
    await choose(box, 'Thanks @m')
    expect(box.value).toBe('Thanks @mia ')
  })
})
