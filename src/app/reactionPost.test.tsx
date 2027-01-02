// @vitest-environment jsdom
// SP-PRODUCT-005B, approved reaction design (founder screenshot, Dec 18; reaction_identity): written reactions are the
// Signature Split Card (the reaction on a cobalt tint first, the original on a mint tint second, a diagonal divider with
// the emblem, REACTION and ORIGINAL badges, both creators linked), video, photo, mixed-media and sequenced reactions are
// immersive (overlapping avatars, "X reacted to Y", the commentary above the media, the reaction in a floating window
// with labelled swap, move and full screen on one timeline), the interaction row is Like, Comment, React, Repost,
// Share, Save, one branded icon is used everywhere, and the 50/50 Split indicator and the publish note show only with
// live_points. The 005B2 behavioural fixes (sync while either video waits, the visible move handle) are kept. Off,
// everything is exactly as before.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import type { ReactNode } from 'react'
import type { AppApi, Features, Post, PostMeta, PostReactionInfo, ReactionOriginal, TakePiece } from './api'
import { AppApiProvider } from './AppApiContext'
import { PostMetaProvider } from './content'
import { PostItem } from './components'
import { ToastProvider } from '../components/ui'
import { VideoProvider } from './video'
import { ReactionPlayer, WrittenReactionPlayer, immersiveAspect } from './reactionPlayer'
import { reactionTimeline } from './reactionTimeline'
import { UploadReaction } from './reactionFlow'
import { TakeSequenceEditor } from './takeSequenceEditor'
import { SPLIT_EXPLANATION, pointsNoteLive, reactionSplitCase, reactionSplitCopy, resetReactionTipForTests } from './reactionIcon'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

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

// Video posts are open unless a test says otherwise (founder decision, Dec 27: React is offered only while they are).
const VIDEOS_OPEN = { enabled: true, canTest: false, maxSeconds: 300, maxBytes: 1e9, maxSourceBytes: 1e9, dailyLimit: 10, postedToday: 0, memberCapBytes: 1e10, memberUsedBytes: 0 }

function show(over: Partial<AppApi>, node: ReactNode) {
  // Anything else the card asks for answers empty, so only what is under test matters.
  const defaults: Partial<AppApi> = { videoStatus: async () => VIDEOS_OPEN, videoLinks: async () => ({}) }
  const api = new Proxy(over, {
    get: (t, k: string) => (k in t ? t[k as keyof AppApi] : k in defaults ? defaults[k as keyof AppApi] : async () => null),
  }) as AppApi
  return render(
    <MemoryRouter initialEntries={['/app']}>
      <AppApiProvider api={api}>
        <VideoProvider>
          <ToastProvider>
            <PostMetaProvider>
              <Routes>
                <Route path="*" element={node} />
              </Routes>
            </PostMetaProvider>
          </ToastProvider>
        </VideoProvider>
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
    livePointsInstalled: async () => true, // these databases have the engine
    features: features({ reactions: true, reactionsAvailable: true, ...f }),
    postReactions: vi.fn(async (ids: string[]) => Object.fromEntries(ids.map((id) => [id, id === T ? info({ reaction }) : info({ takeAllowed: true })]))),
    postMeta: vi.fn(async (ids: string[]) => Object.fromEntries(ids.map((id) => [id, meta()]))),
    takeSegments: vi.fn(async (ids: string[]): Promise<Record<string, TakePiece[]>> => (pieces ? Object.fromEntries(ids.map((id) => [id, pieces])) : {})),
    takeClipLinks: vi.fn(async () => ({})),
    repost: vi.fn(async () => undefined),
  }
}

const photoMedia = { kind: 'photo', width: 1600, height: 1200, description: 'A loaf' } as NonNullable<Post['media']>
const photoOriginal: ReactionOriginal = { ...textOriginal, body: 'Sunrise ride', media: photoMedia }
const rowIds = () => Array.from(screen.getByTestId('post-actions').children).map((el) => el.getAttribute('data-testid'))

describe('005B: switch off, every reaction is exactly as before', () => {
  it('a written reaction: the attribution line and the classic original card; no split card, badges or emblem', async () => {
    show(cardApi({}), <PostItem post={post(T)} />)
    const original = await screen.findByTestId('reaction-original')
    expect(screen.getByTestId('reaction-attribution').textContent).toContain('A reaction to a post by Grace Ade')
    expect(original.className.split(/\s+/)).toEqual(expect.arrayContaining(['rounded-media', 'border', 'border-card-edge', 'bg-paper']))
    for (const id of ['reaction-split-card', 'reaction-immersive', 'reaction-badge', 'original-badge', 'reaction-split-emblem', 'reaction-identity', 'splitpost-reaction-icon']) {
      expect(screen.queryByTestId(id), id).toBeNull()
    }
    expect(screen.getByRole('article').dataset.variant).toBeUndefined()
  })

  it('an ordinary post: the row is Like, Comment, Repost, Share, Save and the React to this pill below it', async () => {
    show(cardApi({}), <PostItem post={post(O, { author: grace })} />)
    await screen.findByTestId('add-take')
    expect(rowIds()).toEqual(['like-action', 'comment-toggle', 'repost-action', 'share-action', 'save-action'])
    expect(screen.getByTestId('post-actions').className).not.toMatch(/justify-between|min-h-11/)
  })
})

describe('005B: written reactions are the Signature Split Card', () => {
  it('one card: the reaction first on the cobalt tint, the original second on the mint tint, a diagonal divider and the emblem between', async () => {
    show(cardApi({ reactionIdentity: true }), <PostItem post={post(T)} />)
    const card = await screen.findByTestId('reaction-split-card')
    const reaction = within(card).getByTestId('reaction-split-reaction')
    const original = within(card).getByTestId('reaction-split-original')
    const divider = within(card).getByTestId('reaction-split-divider')
    // Order: reaction, divider, original.
    expect(reaction.compareDocumentPosition(divider) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(divider.compareDocumentPosition(original) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    // Soft tints and rounded outer corners from the tokens.
    expect(reaction.className.split(/\s+/)).toEqual(expect.arrayContaining(['bg-reaction-tint', 'rounded-t-card']))
    expect(original.className.split(/\s+/)).toEqual(expect.arrayContaining(['bg-original-tint', 'rounded-b-card']))
    // The divider rises left to right; the emblem sits on it, holding the branded mark, decorative.
    const line = divider.querySelector('line')!
    expect([line.getAttribute('x1'), line.getAttribute('y1'), line.getAttribute('x2'), line.getAttribute('y2')]).toEqual(['0', '24', '100', '0'])
    expect(line.getAttribute('class')).toMatch(/stroke-reaction-divider/)
    const emblem = within(divider).getByTestId('reaction-split-emblem')
    expect(emblem.getAttribute('aria-hidden')).toBe('true')
    expect(emblem.className).toMatch(/\bright-5\b/)
    expect(within(emblem).getByTestId('splitpost-reaction-icon')).toBeTruthy()
    // Content: the reaction's words above, the original's below.
    expect(within(reaction).getByTestId('post-caption').textContent).toBe('My take on it')
    expect(within(original).getByTestId('reaction-original').textContent).toBe('Original post: The original')
    expect(within(original).getByTestId('reaction-original').getAttribute('href')).toBe(`/app/post/${O}`)
    expect(screen.getByRole('article').dataset.variant).toBe('reaction')
    // Nothing of the 005B2 presentation is left.
    expect(screen.queryByTestId('reaction-signature-frame')).toBeNull()
    expect(screen.queryByTestId('reaction-attribution')).toBeNull()
  })

  it('both creators are independently identifiable: avatar, name, @username and time, each linking to their own profile', async () => {
    show(cardApi({ reactionIdentity: true }), <PostItem post={post(T)} />)
    const reaction = await screen.findByTestId('reaction-split-reaction')
    const original = screen.getByTestId('reaction-split-original')
    expect(within(reaction).getByRole('link', { name: "Rosa Diaz's profile" }).getAttribute('href')).toBe('/app/u/rosa')
    expect(within(reaction).getByRole('link', { name: 'Rosa Diaz' }).getAttribute('href')).toBe('/app/u/rosa')
    expect(within(reaction).getByRole('link', { name: '@rosa' }).getAttribute('href')).toBe('/app/u/rosa')
    expect(within(reaction).getByTestId('post-permalink').getAttribute('href')).toBe(`/app/post/${T}`)
    expect(within(original).getByRole('link', { name: "Grace Ade's profile" }).getAttribute('href')).toBe('/app/u/grace')
    expect(within(original).getByRole('link', { name: 'Grace Ade' }).getAttribute('href')).toBe('/app/u/grace')
    expect(within(original).getByRole('link', { name: '@grace' }).getAttribute('href')).toBe('/app/u/grace')
    expect(within(original).getByTestId('reaction-original-permalink').getAttribute('href')).toBe(`/app/post/${O}`)
    // Neither section names the other creator.
    expect(within(reaction).queryByRole('link', { name: /Grace/ })).toBeNull()
    expect(within(original).queryByRole('link', { name: /Rosa/ })).toBeNull()
    // The post's menu is in the reaction creator's section.
    expect(within(reaction).getByRole('button', { name: 'More options for this post by Rosa Diaz' })).toBeTruthy()
  })

  it('badges: a cobalt REACTION badge on the reaction, a mint ORIGINAL badge on the original', async () => {
    show(cardApi({ reactionIdentity: true }), <PostItem post={post(T)} />)
    const reaction = await screen.findByTestId('reaction-split-reaction')
    const badge = within(reaction).getByTestId('reaction-badge')
    expect(badge.textContent).toBe('Reaction')
    expect(badge.className.split(/\s+/)).toEqual(expect.arrayContaining(['bg-accent-fill', 'text-on-accent', 'uppercase', 'text-caption']))
    const original = within(screen.getByTestId('reaction-split-original')).getByTestId('original-badge')
    expect(original.textContent).toBe('Original')
    expect(original.className.split(/\s+/)).toEqual(expect.arrayContaining(['bg-original-badge', 'text-on-original-badge', 'uppercase', 'text-caption']))
    expect(screen.getAllByTestId('reaction-badge')).toHaveLength(1)
    expect(screen.getAllByTestId('original-badge')).toHaveLength(1)
  })

  it('one shared interaction row beneath the whole card, never inside it', async () => {
    show(cardApi({ reactionIdentity: true }), <PostItem post={post(T)} />)
    const card = await screen.findByTestId('reaction-split-card')
    const rows = screen.getAllByTestId('post-actions')
    expect(rows).toHaveLength(1)
    expect(card.contains(rows[0])).toBe(false)
    expect(card.compareDocumentPosition(rows[0]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    // A reaction can't be reacted to (the server's rule): no React here, the rest in order.
    await waitFor(() => expect(rowIds()).toEqual(['like-action', 'comment-toggle', 'repost-action', 'share-action', 'save-action']))
  })

  // SP-PRODUCT-007 refinements (Floating): words written to a photo or video original now share the Floating identity
  // (the original as the main picture, the words under it); the Split Card stays for a text original.
  it('photo over text: the reaction photo sits in the cobalt section; text over photo: the Floating view, the original photo first, the words under it', async () => {
    show(cardApi({ reactionIdentity: true, photos: true }), <PostItem post={post(T, { media: photoMedia })} />)
    const reaction = await screen.findByTestId('reaction-split-reaction')
    expect(within(reaction).getByTestId('post-photo')).toBeTruthy()
    expect(within(screen.getByTestId('reaction-split-original')).queryByTestId('reaction-original-media')).toBeNull()
    cleanup()
    show(cardApi({ reactionIdentity: true, photos: true }, { state: 'available', originalCreator: grace, original: photoOriginal }), <PostItem post={post(T)} />)
    const view = await screen.findByTestId('reaction-immersive')
    expect(view.dataset.layout).toBe('written-visual')
    expect(screen.queryByTestId('reaction-split-card')).toBeNull()
    const media = within(view).getByTestId('reaction-original-media')
    expect(media.dataset.kind).toBe('photo')
    expect(media.getAttribute('href')).toBe(`/app/post/${O}`)
    expect(within(media).getByText("Open Grace Ade's original photo").className).toBe('sr-only')
    expect(within(media).getByTestId('reaction-original-credit').textContent).toBe('Original · Grace')
    expect(within(view).getByTestId('reaction-identity').textContent).toBe('Rosa Diazreacted toGrace Ade')
    const caption = within(view).getByTestId('post-caption')
    expect(caption.textContent).toBe('My take on it')
    expect(media.compareDocumentPosition(caption) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('long creator names and long captions: names are cut short with an ellipsis, words wrap, the original is clamped', async () => {
    const longName = { id: 'r9', username: 'alexandria_longname', displayName: 'Alexandria Montgomery-Fitzwilliam the Third of Somewhere' }
    const longText = 'A '.repeat(400).trim() + ' supercalifragilisticexpialidocious-and-then-some-unbroken-word'
    show(
      cardApi({ reactionIdentity: true }, { state: 'available', originalCreator: { ...grace, displayName: longName.displayName }, original: { ...textOriginal, author: { ...grace, displayName: longName.displayName }, body: longText } }),
      <PostItem post={post(T, { author: longName, body: longText })} />,
    )
    const card = await screen.findByTestId('reaction-split-card')
    const names = within(card).getAllByTestId('reaction-name')
    expect(names).toHaveLength(2)
    for (const n of names) expect(n.className.split(/\s+/)).toEqual(expect.arrayContaining(['block', 'min-w-0', 'truncate']))
    // The badge never shrinks away beside a long name.
    expect(within(card).getByTestId('reaction-badge').className).toMatch(/\bshrink-0\b/)
    const caption = within(card).getByTestId('post-caption')
    expect(caption.className.split(/\s+/)).toEqual(expect.arrayContaining(['whitespace-pre-wrap', 'break-words']))
    expect(caption.textContent).toBe(longText)
    expect(within(card).getByTestId('reaction-original').querySelector('.line-clamp-4')).toBeTruthy()
  })
})

describe('005B: the original is unavailable or removed', () => {
  it('removed: the mint section says "Original no longer available" with no media; the reaction section is intact', async () => {
    show(cardApi({ reactionIdentity: true }, { state: 'removed', originalCreator: grace, original: null }), <PostItem post={post(T)} />)
    const card = await screen.findByTestId('reaction-split-card')
    expect(card.dataset.state).toBe('removed')
    const original = within(card).getByTestId('reaction-split-original')
    expect(within(original).getByTestId('reaction-original-gone').textContent).toBe('Original no longer available')
    expect(within(original).queryByTestId('reaction-original-media')).toBeNull()
    expect(within(original).queryByTestId('reaction-original')).toBeNull()
    // Its creator is still named and linked (the server keeps them while they are visible).
    expect(within(original).getByRole('link', { name: 'Grace Ade' }).getAttribute('href')).toBe('/app/u/grace')
    // With no time to show, the meta line is just the username: no dangling separator.
    expect(within(original).getByText('@grace').parentElement?.textContent).toBe('@grace')
    const reaction = within(card).getByTestId('reaction-split-reaction')
    expect(within(reaction).getByTestId('post-caption').textContent).toBe('My take on it')
    expect(within(reaction).getByTestId('reaction-badge')).toBeTruthy()
  })

  it('unavailable, creator not visible: no name and no link for the original, still "Original no longer available"', async () => {
    show(cardApi({ reactionIdentity: true }, { state: 'unavailable', originalCreator: null, original: null }), <PostItem post={post(T)} />)
    const original = await screen.findByTestId('reaction-split-original')
    expect(within(original).getByTestId('reaction-original-gone').textContent).toBe('Original no longer available')
    expect(within(original).queryAllByRole('link')).toHaveLength(0)
    expect(original.textContent).toContain('Original post')
  })
})

describe('005B: video, photo, mixed-media and sequenced reactions are immersive', () => {
  const kinds: Array<[string, Partial<Features>, Partial<Post>, PostReactionInfo['reaction'], TakePiece[] | undefined, string, string]> = [
    ['recorded video', { takeSequencing: true, takeV2: true }, {}, { state: 'available', originalCreator: grace, original: videoOriginal }, [piece({})], 'recorded', 'recorded-reaction'],
    [
      'written at a moment of a video',
      { takeSequencing: true, takeV2: true },
      {},
      { state: 'available', originalCreator: grace, original: videoOriginal },
      [piece({ clip: false, text: 'Here!', atMs: 12_000, durationMs: null })],
      'written',
      'written-reaction',
    ],
    [
      'sequenced',
      { takeSequencing: true },
      {},
      { state: 'available', originalCreator: grace, original: videoOriginal },
      [piece({ placement: 'before', atMs: null, clip: false, text: 'First', durationMs: null }), piece({ position: 1 })],
      'sequenced',
      'sequenced-take',
    ],
    ['mixed media (a recorded video to a photo)', { takeSequencing: true, takeV2: true, photos: true }, {}, { state: 'available', originalCreator: grace, original: photoOriginal }, [piece({ placement: 'after', atMs: null })], 'recorded', 'recorded-reaction'],
    ['photo on photo', { photos: true }, { media: photoMedia }, { state: 'available', originalCreator: grace, original: photoOriginal }, undefined, 'photo-pair', 'reaction-photo-pair'],
  ]
  for (const [name, f, over, reaction, pieces, layout, inner] of kinds) {
    // SP-PRODUCT-007 refinements (Floating, founder approved Dec 23) supersede two 005B details: "reacted to" is now
    // editorial words in the display face (was a cobalt pill), and the caption sits under the media (was above it).
    it(`${name}: overlapping avatars, "Rosa Diaz reacted to Grace Ade" with the reaction symbol, the media, then the caption; off, as before`, async () => {
      show(cardApi({ reactionIdentity: true, ...f }, reaction, pieces), <PostItem post={post(T, over)} />)
      const view = await waitFor(() => {
        const v = screen.getByTestId('reaction-immersive')
        expect(v.dataset.layout).toBe(layout)
        return v
      })
      const media = await waitFor(() => within(view).getByTestId(inner))
      const avatars = within(view).getByTestId('reaction-avatars')
      const links = within(avatars).getAllByRole('link')
      expect(links.map((l) => l.getAttribute('href'))).toEqual(['/app/u/rosa', '/app/u/grace'])
      // The reaction creator's picture sits over the original creator's.
      expect((links[0].parentElement as HTMLElement).className).toMatch(/\bz-10\b/)
      expect((links[1].parentElement as HTMLElement).className).toMatch(/(^| )-ml-2\.5( |$)/)
      const line = within(view).getByTestId('reaction-identity')
      expect(line.textContent).toBe('Rosa Diazreacted toGrace Ade')
      const words = within(line).getByTestId('reaction-reacted-to')
      expect(words.className).not.toMatch(/bg-reaction-pill|rounded-full/)
      expect(line.className.split(/\s+/)).toContain('font-display')
      for (const n of within(line).getAllByTestId('reaction-name')) expect(n.className.split(/\s+/)).toEqual(expect.arrayContaining(['font-display', 'truncate']))
      // The Splitpost reaction symbol, decorative, beside the menu.
      const symbol = within(view).getByTestId('reaction-symbol')
      expect(within(symbol).getByTestId('splitpost-reaction-icon').getAttribute('aria-hidden')).toBe('true')
      expect(within(view).getByTestId('reaction-attribution-header').dataset.style).toBe('floating')
      expect(within(line).getByRole('link', { name: 'Rosa Diaz' }).getAttribute('href')).toBe('/app/u/rosa')
      expect(within(line).getByRole('link', { name: 'Grace Ade' }).getAttribute('href')).toBe('/app/u/grace')
      // The caption under the media.
      const caption = within(view).getByTestId('post-caption')
      expect(media.compareDocumentPosition(caption) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
      expect(screen.queryByTestId('reaction-split-card')).toBeNull()
      expect(screen.getByRole('article').textContent ?? '').not.toMatch(/50\s*\/\s*50|creator points/i)
      cleanup()
      // Off: the same reaction exactly as before (the inner player or card, no immersive header).
      show(cardApi(f, reaction, pieces), <PostItem post={post(T, over)} />)
      await waitFor(() => expect(screen.getByTestId('reaction-embed')).toBeTruthy())
      expect(screen.queryByTestId('reaction-immersive')).toBeNull()
      expect(screen.queryByTestId('reaction-reacted-to')).toBeNull()
    })
  }

  it('sequenced, before playback: the original fills a frame with a translucent "Original · Grace" label and one labelled Play', async () => {
    show(
      cardApi({ reactionIdentity: true, takeSequencing: true }, { state: 'available', originalCreator: grace, original: videoOriginal }, [piece({ placement: 'before', atMs: null, clip: false, text: 'First', durationMs: null }), piece({ position: 1 })]),
      <PostItem post={post(T)} />,
    )
    const take = await screen.findByTestId('sequenced-take')
    expect(take.dataset.immersive).toBe('')
    expect(within(take).getByTestId('sequenced-take-credit').textContent).toBe('Original · Grace')
    expect(within(take).getByTestId('sequenced-take-credit').className).toMatch(/bg-scrim/)
    expect(within(take).getByRole('button', { name: 'Play reaction: A reaction in 2 parts with the original by Grace Ade' })).toBeTruthy()
  })

  it('SP-PRODUCT-007 Floating: a photo reaction to a video floats over the original video\'s poster, with the same identity', async () => {
    show(cardApi({ reactionIdentity: true, photos: true }, { state: 'available', originalCreator: grace, original: videoOriginal }), <PostItem post={post(T, { media: photoMedia })} />)
    const view = await screen.findByTestId('reaction-immersive')
    expect(view.dataset.layout).toBe('photo-pair')
    const pair = within(view).getByTestId('reaction-photo-pair')
    expect(within(pair).getByTestId('reaction-original-credit').textContent).toBe('Original · Grace')
    expect(within(within(pair).getByTestId('reaction-own')).getByTestId('reaction-own-credit').textContent).toBe('Reaction · Rosa')
    expect(within(view).getByTestId('reaction-symbol')).toBeTruthy()
    expect(screen.queryByTestId('reaction-split-card')).toBeNull()
    cleanup()
    // An original no longer available keeps the Split Card (its "no longer available" note).
    show(cardApi({ reactionIdentity: true, photos: true }, { state: 'removed', originalCreator: grace, original: null }), <PostItem post={post(T, { media: photoMedia })} />)
    expect(await screen.findByTestId('reaction-split-card')).toBeTruthy()
  })

  it('photo on photo: the original is the main picture, the reaction photo floats; the swap is labelled and swaps them', async () => {
    show(cardApi({ reactionIdentity: true, photos: true }, { state: 'available', originalCreator: grace, original: photoOriginal }), <PostItem post={post(T, { media: photoMedia })} />)
    const pair = await screen.findByTestId('reaction-photo-pair')
    expect(pair.dataset.primary).toBe('original')
    expect(within(pair).getByTestId('reaction-original-credit').textContent).toBe('Original · Grace')
    const small = within(pair).getByTestId('reaction-own')
    expect(small.className.split(/\s+/)).toEqual(expect.arrayContaining(['rounded-2xl', 'border-[3px]', 'border-floating-edge']))
    // The window's label in full, an ivory pill in midnight type (SP-PRODUCT-007 Floating; was "Rosa" on a scrim).
    const ownCredit = within(small).getByTestId('reaction-own-credit')
    expect(ownCredit.textContent).toBe('Reaction · Rosa')
    expect(ownCredit.className.split(/\s+/)).toEqual(expect.arrayContaining(['bg-floating-edge', 'text-on-floating-edge']))
    fireEvent.click(within(pair).getByRole('button', { name: "Show Rosa Diaz's photo larger" }))
    expect(pair.dataset.primary).toBe('reaction')
    expect(within(pair).getByRole('button', { name: "Show Grace Ade's photo larger" })).toBeTruthy()
    expect(within(pair).getByTestId('watch-original').getAttribute('href')).toBe(`/app/post/${O}`)
  })
})

describe('005B: the interaction row', () => {
  it('switch on: exactly Like, Comment, React, Repost, Share, Save, spread evenly; no isolated React at the far right', async () => {
    show(cardApi({ reactionIdentity: true }), <PostItem post={post(O, { author: grace })} />)
    await screen.findByTestId('react-icon')
    const row = screen.getByTestId('post-actions')
    expect(rowIds()).toEqual(['like-action', 'comment-toggle', 'react-icon', 'repost-action', 'share-action', 'save-action'])
    expect(row.className.split(/\s+/)).toContain('justify-between')
    const react = screen.getByTestId('react-icon')
    expect(react.className).not.toMatch(/\bml-auto\b/)
    expect(row.lastElementChild).not.toBe(react)
    // 44px targets for every control in the row.
    for (const c of ['[&>a]:min-h-11', '[&>a]:min-w-11', '[&>button]:min-h-11', '[&>button]:min-w-11', '[&_[data-testid=repost-action]]:min-h-11', '[&_[data-testid=share-action]]:min-w-11']) {
      expect(row.className.split(/\s+/)).toContain(c)
    }
    expect(react.className.split(/\s+/)).toContain('size-11')
    // React is branded (cobalt and mint); the others stay neutral.
    const parts = Array.from(react.querySelectorAll('[data-part]')).map((p) => p.getAttribute('class'))
    expect(parts).toEqual(['fill-accent-fill', 'fill-mint'])
    for (const id of ['like-action', 'comment-toggle']) expect(screen.getByTestId(id).className).toMatch(/text-sp-muted/)
  })

  it('SP-PRODUCT-006A: with design_v2 the counts are grouped ("2,148"), the names say the same, and the row keeps space at 320px', async () => {
    const api = { ...cardApi({ reactionIdentity: true, designV2: true }), postMeta: vi.fn(async (ids: string[]) => Object.fromEntries(ids.map((id) => [id, { ...meta(), repostCount: 1148 }]))) }
    show(api, <PostItem post={post(O, { author: grace, likeCount: 2148, commentCount: 1327 })} />)
    await screen.findByTestId('react-icon')
    await waitFor(() => expect(screen.getByTestId('repost-action').textContent).toContain('1,148'))
    // Label in name (WCAG 2.5.3): each name holds the visible, grouped count.
    expect(screen.getByRole('button', { name: 'Like, 2,148 likes' })).toBe(screen.getByTestId('like-action'))
    expect(screen.getByRole('button', { name: '1,327 comments' })).toBe(screen.getByTestId('comment-toggle'))
    expect(screen.getByRole('button', { name: 'Repost, 1,148 reposts' })).toBe(screen.getByTestId('repost-action'))
    const row = screen.getByTestId('post-actions').className.split(/\s+/)
    for (const c of ['gap-1', 'max-[359.98px]:gap-[3px]', 'max-[359.98px]:[&_[data-testid=like-action]]:px-0', 'max-[359.98px]:[&_.tabular-nums]:text-caption']) expect(row).toContain(c)
    expect(row).not.toContain('gap-0.5')
    // Icons never shrink.
    for (const id of ['like-action', 'comment-toggle', 'repost-action']) expect(screen.getByTestId(id).querySelector('svg')!.getAttribute('class')).toMatch(/\bshrink-0\b/)
  })

  it('design_v2 off: the counts as before ("2148"), the row spacing as before', async () => {
    show(cardApi({ reactionIdentity: true }), <PostItem post={post(O, { author: grace, likeCount: 2148, commentCount: 1327 })} />)
    await screen.findByTestId('react-icon')
    expect(screen.getByRole('button', { name: 'Like, 2148 likes' })).toBe(screen.getByTestId('like-action'))
    expect(screen.getByRole('button', { name: '1327 comments' })).toBe(screen.getByTestId('comment-toggle'))
    const row = screen.getByTestId('post-actions').className.split(/\s+/)
    expect(row).toContain('gap-0.5')
    expect(row).not.toContain('gap-1')
  })

  it('switch on, on the post page (comment count, not a button): the same order', async () => {
    show(cardApi({ reactionIdentity: true }), <PostItem post={post(O, { author: grace })} linkToPost={false} />)
    await screen.findByTestId('react-icon')
    expect(rowIds()).toEqual(['like-action', 'comment-count', 'react-icon', 'repost-action', 'share-action', 'save-action'])
  })

  it('switch on, where React is not allowed (your own post, or the creator does not allow it): React stays hidden, the rest in order', async () => {
    show(cardApi({ reactionIdentity: true }), <PostItem post={post(O, { author: grace, isMine: true })} />)
    await waitFor(() => expect(screen.getByTestId('post-actions')).toBeTruthy())
    await new Promise((r) => setTimeout(r, 30))
    expect(screen.queryByTestId('react-icon')).toBeNull()
    expect(rowIds().slice(0, 5)).toEqual(['like-action', 'comment-toggle', 'repost-action', 'share-action', 'save-action'])
  })
})

describe('005B: one branded reaction icon everywhere', () => {
  it('every placement is the same component with the same geometry (row, split-card emblem), unique clip ids, decorative', async () => {
    const api = {
      ...cardApi({ reactionIdentity: true }),
      postReactions: vi.fn(async () => ({ [O]: info({ takeAllowed: true }), [T]: info({ reaction: { state: 'available', originalCreator: grace, original: textOriginal } }) })),
    }
    show(
      api,
      <>
        <PostItem post={post(O, { author: grace })} />
        <PostItem post={post(T)} />
      </>,
    )
    await screen.findByTestId('reaction-split-emblem')
    await screen.findByTestId('react-icon')
    const icons = screen.getAllByTestId('splitpost-reaction-icon')
    expect(icons.length).toBeGreaterThanOrEqual(2)
    const shape = (svg: Element) => Array.from(svg.querySelectorAll('path, polygon')).map((p) => p.getAttribute('d') ?? p.getAttribute('points')).join('|')
    for (const svg of icons) {
      expect(shape(svg)).toBe(shape(icons[0]))
      expect(svg.getAttribute('aria-hidden')).toBe('true')
      expect(svg.getAttribute('viewBox')).toBe('0 0 24 24')
    }
    const ids = icons.flatMap((svg) => Array.from(svg.querySelectorAll('clipPath')).map((c) => c.id))
    expect(new Set(ids).size).toBe(ids.length)
    // The interactive placement is named React.
    expect(screen.getByRole('link', { name: 'React' }).contains(icons.find((i) => screen.getByTestId('react-icon').contains(i))!)).toBe(true)
  })

  it('the mark has a single source: every placement imports SplitpostReactionIcon, and nothing else draws it', () => {
    const dir = join(__dirname)
    const files = readdirSync(dir).filter((n) => /\.tsx$/.test(n) && !/\.test\.tsx$/.test(n))
    const drawing = files.filter((n) => readFileSync(join(dir, n), 'utf8').includes('data-testid="splitpost-reaction-icon"'))
    expect(drawing).toEqual(['reactionIcon.tsx'])
    const users = files.filter((n) => /<SplitpostReactionIcon\b/.test(readFileSync(join(dir, n), 'utf8'))).sort()
    expect(users).toEqual(['activity.tsx', 'activityFeed.tsx', 'components.tsx', 'guideV2.tsx', 'mosaicGrid.tsx', 'pages.tsx', 'profileGrid.tsx', 'profileSignature.tsx', 'reactionCard.tsx', 'reactionFlow.tsx', 'reactionIcon.tsx', 'supportCreator.tsx'])
  })
})

describe('005B: the 50/50 Split indicator (only with reaction_identity and live_points)', () => {
  const article = () => screen.getByRole('article').textContent ?? ''

  it('live_points off (today): no indicator and no split or points wording anywhere on the card', async () => {
    show(cardApi({ reactionIdentity: true }), <PostItem post={post(T)} />)
    await screen.findByTestId('reaction-split-card')
    await new Promise((r) => setTimeout(r, 20))
    expect(screen.queryByTestId('reaction-split-badge')).toBeNull()
    expect(article()).not.toMatch(/50\s*\/\s*50|split|points|earn/i)
  })

  it('005C: reaction_permanence on, live_points off: no indicator and no split or points wording for any original state', async () => {
    const states: Array<PostReactionInfo['reaction']> = [
      { state: 'available', originalCreator: grace, original: textOriginal, originalState: 'active' },
      { state: 'available', originalCreator: grace, original: { ...textOriginal, retained: true }, originalState: 'deleted_by_creator', permanent: true },
      { state: 'removed', originalCreator: null, original: null, originalState: 'account_deleted', permanent: true, formerOriginal: { id: O, body: 'Kept', createdAt: '2026-12-11T10:00:00Z', media: null } },
      { state: 'removed', originalCreator: grace, original: null, originalState: 'removed_by_moderation' },
      { state: 'removed', originalCreator: grace, original: null, originalState: 'removed_on_request', permanent: true },
      { state: 'available', originalCreator: grace, original: textOriginal, originalState: 'removal_reversed' },
    ]
    for (const reaction of states) {
      show(cardApi({ reactionIdentity: true, reactionPermanence: true }, reaction), <PostItem post={post(T)} />)
      await screen.findByTestId('reaction-split-card')
      await new Promise((r) => setTimeout(r, 20))
      expect(screen.queryByTestId('reaction-split-badge')).toBeNull()
      expect(article()).not.toMatch(/50\s*\/\s*50|100%|split|points|earn|withheld/i)
      cleanup()
    }
  })

  it('live_points on but reaction_identity off: nothing changes', async () => {
    show(cardApi({ livePoints: true }), <PostItem post={post(T)} />)
    await screen.findByTestId('reaction-attribution')
    expect(screen.queryByTestId('reaction-split-badge')).toBeNull()
    expect(article()).not.toMatch(/50\s*\/\s*50/)
  })

  it('both on: a subtle "50/50" chip in the reaction creator\'s line; a tap explains the split', async () => {
    show(cardApi({ reactionIdentity: true, livePoints: true }), <PostItem post={post(T)} />)
    const chip = await screen.findByTestId('reaction-split-badge')
    expect(within(screen.getByTestId('reaction-split-reaction')).getByTestId('reaction-split-badge')).toBe(chip)
    expect(chip.dataset.case).toBe('active')
    expect(chip.textContent).toContain('50/50')
    // SP-PRODUCT-005 UI corrections: REACTION on the left, 50/50 on the right of their own row, justified apart; the
    // name has the full line below, so at 320px neither badge overlaps the other and the name is not squeezed out.
    const section = screen.getByTestId('reaction-split-reaction')
    const row = within(section).getByTestId('reaction-byline-row')
    expect(row.className.split(/\s+/)).toEqual(expect.arrayContaining(['flex', 'justify-between', 'gap-2', 'min-w-0']))
    const [identity, aside] = Array.from(row.children) as HTMLElement[]
    expect(identity.dataset.testid).toBe('reaction-byline-identity')
    expect(within(identity).getByTestId('reaction-badge').className.split(/\s+/)).toContain('shrink-0')
    expect(within(identity).queryByTestId('reaction-name')).toBeNull()
    expect(aside.dataset.testid).toBe('reaction-byline-aside')
    expect(aside.className.split(/\s+/)).toContain('shrink-0')
    expect(aside.contains(chip)).toBe(true)
    expect(identity.contains(chip)).toBe(false)
    const nameLine = within(section).getByTestId('reaction-byline-name')
    expect(row.compareDocumentPosition(nameLine) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(within(nameLine).getByTestId('reaction-name').textContent).toBe('Rosa Diaz')
    expect(nameLine.contains(chip)).toBe(false)
    expect(chip.className).toMatch(/\bmin-h-11\b/)
    expect(chip.getAttribute('aria-expanded')).toBe('false')
    expect(screen.queryByTestId('reaction-split-explanation')).toBeNull()
    fireEvent.click(chip)
    expect(chip.getAttribute('aria-expanded')).toBe('true')
    const panel = screen.getByTestId('reaction-split-explanation')
    expect(chip.getAttribute('aria-controls')).toBe(panel.id)
    expect(within(panel).getByTestId('reaction-split-detail').textContent).toBe(
      'The original creator and the reaction creator each receive 50% of the eligible creator points generated by this reaction.',
    )
    expect(within(panel).getAllByTestId('reaction-split-share').map((s) => s.textContent)).toEqual(['Rosa Diaz · Reaction50%', 'Grace Ade · Original50%'])
    fireEvent.click(chip)
    expect(screen.queryByTestId('reaction-split-explanation')).toBeNull()
  })

  it('both on, immersive: the chip sits in the "reacted to" header', async () => {
    show(cardApi({ reactionIdentity: true, livePoints: true, takeSequencing: true, takeV2: true }, { state: 'available', originalCreator: grace, original: videoOriginal }, [piece({})]), <PostItem post={post(T)} />)
    const header = await screen.findByTestId('reaction-attribution-header')
    const chip = await within(header).findByTestId('reaction-split-badge')
    expect(chip.textContent).toContain('50/50')
    // SP-PRODUCT-005 UI corrections: the "reacted to" identity keeps the first line; the chip sits at the right end of
    // the "@username · time" line, justified apart from it, never inside the identity.
    expect(within(header).getByTestId('reaction-identity').contains(chip)).toBe(false)
    const row = within(header).getByTestId('reaction-byline-row')
    expect(row.className.split(/\s+/)).toEqual(expect.arrayContaining(['flex', 'flex-wrap', 'justify-between', 'gap-x-2', 'min-w-0']))
    const aside = within(row).getByTestId('reaction-byline-aside')
    expect(aside.contains(chip)).toBe(true)
    // Neither side gives way: the chip wraps to the right end of its own line instead of cutting the time short.
    expect(aside.className.split(/\s+/)).toEqual(expect.arrayContaining(['shrink-0', 'ml-auto']))
    expect((row.firstElementChild as HTMLElement).className.split(/\s+/)).toEqual(expect.arrayContaining(['shrink-0', 'max-w-full']))
    expect(row.lastElementChild).toBe(aside)
    expect(row.textContent).toMatch(/@/)
  })

  it('both on, the original gone: no 50% for the original creator, and the card says why no allocation is shown', async () => {
    for (const state of ['removed', 'unavailable'] as const) {
      show(cardApi({ reactionIdentity: true, livePoints: true }, { state, originalCreator: grace, original: null }), <PostItem post={post(T)} />)
      const chip = await screen.findByTestId('reaction-split-badge')
      expect(chip.dataset.case).toBe('unknown')
      expect(chip.textContent).not.toMatch(/50/)
      fireEvent.click(chip)
      const panel = screen.getByTestId('reaction-split-explanation')
      expect(panel.textContent).toContain('The original is no longer available, so no allocation is shown for its creator.')
      expect(panel.textContent).not.toMatch(/50%/)
      cleanup()
    }
  })

  it('the allocation copy for every case: active 50/50, a voluntary deletion 100% to the reaction creator, moderation withholds the original share', () => {
    expect(reactionSplitCase({ state: 'available', originalCreator: grace, original: textOriginal })).toBe('active')
    expect(reactionSplitCase({ state: 'removed', originalCreator: grace, original: null })).toBe('unknown')
    expect(reactionSplitCase({ state: 'unavailable', originalCreator: null, original: null })).toBe('unknown')
    const active = reactionSplitCopy('active', 'Rosa Diaz', 'Grace Ade')
    expect(active.chip).toBe('50/50')
    expect(active.detail).toBe(SPLIT_EXPLANATION)
    expect(active.shares).toEqual([
      { who: 'Rosa Diaz', role: 'Reaction', share: '50%' },
      { who: 'Grace Ade', role: 'Original', share: '50%' },
    ])
    const deleted = reactionSplitCopy('deleted', 'Rosa Diaz', 'Grace Ade')
    expect(deleted.chip).toBe('100%')
    expect(deleted.detail).toBe('The original was voluntarily deleted, so Rosa Diaz receives 100% of the eligible creator points generated by this reaction.')
    expect(deleted.shares).toEqual([{ who: 'Rosa Diaz', role: 'Reaction', share: '100%' }])
    const moderated = reactionSplitCopy('moderated', 'Rosa Diaz', 'Grace Ade')
    expect(moderated.detail).toContain("the original creator's share is withheld")
    expect(moderated.shares.find((s) => s.role === 'Original')?.share).toBe('Withheld')
    expect(JSON.stringify(moderated)).not.toMatch(/Grace Ade[^}]*50%/)
    const unknown = reactionSplitCopy('unknown', 'Rosa Diaz', 'Grace Ade')
    expect(unknown.shares).toEqual([])
    expect(unknown.chip).toBe('Split')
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

describe('005B: the immersive players say who is who and keep their controls discoverable (005B2 sync fixes kept)', () => {
  // Splitpost v8.3: these are the picture-in-picture layout's labels and controls (stacked is the default with
  // reaction_identity on; reactionPip.test.tsx covers it).
  beforeEach(() => window.localStorage.setItem('splitpost.reaction_layout', 'pip'))
  afterEach(() => window.localStorage.clear())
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
    expect(within(player).getByTestId('reaction-expand').className).not.toMatch(/focus-visible:outline/)
    // The controls stay under the picture, the frame keeps its 3:4 shape, the small window its ring.
    const frame = within(player).getByTestId('reaction-frame')
    expect(frame.contains(within(player).getByTestId('reaction-toggle'))).toBe(false)
    expect(frame.className).toMatch(/aspect-\[3\/4\]/)
    expect(within(player).getByTestId('reaction-own').className).toMatch(/ring-2/)
    expect(within(player).queryByTestId('reaction-controls')).toBeNull()
  })

  it('on: one synchronized timeline across the bottom of the picture (play, scrubber, time, full screen), the window kept clear above it', () => {
    const { player } = renderPlayer(true)
    const frame = within(player).getByTestId('reaction-frame')
    const bar = within(frame).getByTestId('reaction-controls')
    expect(bar.className.split(/\s+/)).toEqual(expect.arrayContaining(['absolute', 'bottom-2', 'bg-scrim', 'rounded-full']))
    expect(within(bar).getByRole('button', { name: 'Play reaction' })).toBeTruthy()
    expect(within(bar).getByRole('slider', { name: 'Reaction timeline' })).toBeTruthy()
    expect(within(bar).getByRole('button', { name: 'Full screen' })).toBeTruthy()
    expect(bar.textContent).toContain('0:00 / 0:08')
    // The floating window: rounded, a refined ivory border (SP-PRODUCT-007 Floating; was a thin white one), above the bar.
    const own = within(player).getByTestId('reaction-own')
    expect(own.className.split(/\s+/)).toEqual(expect.arrayContaining(['rounded-2xl', 'border-[3px]', 'border-floating-edge', 'bottom-16', 'right-3']))
  })

  it("on: the frame takes the original's shape, held between 3:4 and 16:9", () => {
    expect(immersiveAspect(1920, 1080)).toBeCloseTo(16 / 9)
    expect(immersiveAspect(3000, 1000)).toBeCloseTo(16 / 9)
    expect(immersiveAspect(720, 1280)).toBeCloseTo(3 / 4)
    expect(immersiveAspect(1600, 1200)).toBeCloseTo(4 / 3)
    expect(immersiveAspect(null, null)).toBeCloseTo(4 / 3)
    render(
      <ReactionPlayer
        clips={['https://x.test/a.mp4']}
        timeline={timeline}
        original={{ kind: 'video', src: 'https://x.test/o.mp4', poster: null, durationMs: 60_000, aspect: 16 / 10 }}
        creditName="Grace Ade"
        reactorName="Rosa Diaz"
        label={label}
        identity
      />,
    )
    expect(screen.getByTestId('reaction-frame').style.aspectRatio).toBe(String(16 / 10))
  })

  // SP-PRODUCT-007 refinements (Floating) supersede the short window label: the window always reads "Reaction · Rosa"
  // (or "Original · Grace" once swapped) on an ivory pill; the large picture keeps the translucent scrim label.
  it('on: "Original · Grace" translucent on the main picture, "Reaction · Rosa" on an ivory pill in the window, and they follow a swap', () => {
    const { player } = renderPlayer(true)
    const credit = within(player).getByTestId('reaction-original-credit')
    expect(credit.textContent).toBe('Original · Grace')
    expect(credit.className.split(/\s+/)).toEqual(expect.arrayContaining(['bg-scrim', 'text-on-media', 'backdrop-blur-sm', 'truncate']))
    expect(credit.className).not.toMatch(/bg-accent-2/)
    const own = within(player).getByTestId('reaction-own-credit')
    expect(own.textContent).toBe('Reaction · Rosa')
    expect(own.dataset.side).toBe('small')
    expect(own.className.split(/\s+/)).toEqual(expect.arrayContaining(['bg-floating-edge', 'text-on-floating-edge', 'truncate']))
    expect(within(player).getByTestId('reaction-own').contains(own)).toBe(true)
    fireEvent.click(within(player).getByRole('button', { name: "Show Rosa Diaz's reaction larger" }))
    expect(player.dataset.primary).toBe('reaction')
    expect(within(player).getByTestId('reaction-own-credit').textContent).toBe('Reaction · Rosa')
    expect(within(player).getByTestId('reaction-original-credit').textContent).toBe('Original · Grace')
    expect(within(player).getByTestId('reaction-original-credit').className.split(/\s+/)).toContain('bg-floating-edge')
    expect(within(player).getByTestId('reaction-own-credit').className.split(/\s+/)).toContain('bg-scrim')
    expect(within(player).getByTestId('reaction-own-credit').dataset.side).toBe('left')
    // With the small window on the left, the large label moves right, clear of it (it moves only while playing).
    fireEvent.click(within(player).getByRole('button', { name: `Play ${label}` }))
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
    // SP-PRODUCT-005 UI corrections: locked before playback (no move handle); the handle shows once it plays.
    expect(within(player).queryByRole('button', { name: "Move Rosa Diaz's reaction" })).toBeNull()
    fireEvent.click(within(player).getByRole('button', { name: `Play ${label}` }))
    const move = within(player).getByRole('button', { name: "Move Rosa Diaz's reaction" })
    expect(move.className).not.toMatch(/\bopacity-0\b/)
    expect(move.className.split(/\s+/)).toContain('size-11')
    expect(move.dataset.visible).toBe('')
    expect(move.getAttribute('title')).toBe("Move Rosa Diaz's reaction")
    const expand = within(player).getByRole('button', { name: 'Full screen' })
    expect(expand.getAttribute('title')).toBe('Full screen')
    // On the picture, the focus ring is white (on-media) so it shows on the translucent bar.
    for (const b of [expand, within(player).getByTestId('reaction-toggle')]) {
      expect(b.className.split(/\s+/)).toEqual(expect.arrayContaining(['size-11', 'focus-visible:outline-on-media']))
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

  it('the written player: on, a translucent "Original · Grace" label, the timeline on the picture, cobalt author on the words, full screen; off, as before', async () => {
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
    const credit = within(player).getByTestId('written-reaction-credit')
    expect(credit.textContent).toBe('Original · Grace')
    expect(credit.className.split(/\s+/)).toEqual(expect.arrayContaining(['bg-scrim', 'backdrop-blur-sm']))
    expect(within(player).getByTestId('written-reaction-frame').className).not.toMatch(/ring-sp-secondary/)
    expect(within(player).getByTestId('written-reaction-frame').contains(within(player).getByTestId('reaction-controls'))).toBe(true)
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

describe('005B: before publishing, the points note only while live_points (and reaction_identity) are on', () => {
  const flowApi = (f: Partial<Features>) =>
    ({
      livePointsInstalled: async () => true, // these databases have the engine
      features: features(f),
      createReaction: vi.fn(async () => 'take-1'),
      createSequencedReaction: vi.fn(async () => 'take-2'),
    }) as unknown as Partial<AppApi>

  // A reaction is a video (founder decision, Dec 27): the publish step is Upload's (or Record's), here a video chosen as a
  // reaction to a text original (no alignment, the caption optional).
  function uploadTo(api: Partial<AppApi>) {
    vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => undefined)
    show(api, <UploadReaction original={textOriginal} options={{ joining: true }} onShared={vi.fn()} onCancel={vi.fn()} measure={async () => 20_000} />)
    fireEvent.change(screen.getByTestId('reaction-upload-input'), { target: { files: [new File(['v'], 'mine.mp4', { type: 'video/mp4' })] } })
  }

  it('reaction_identity off: no note, Share reaction as before', async () => {
    const api = flowApi({})
    uploadTo(api)
    await screen.findByRole('button', { name: 'Share reaction' })
    await waitFor(() => expect(api.features).toHaveBeenCalled())
    await new Promise((r) => setTimeout(r, 20))
    expect(screen.queryByTestId('reaction-points-note')).toBeNull()
    expect(screen.getByRole('button', { name: 'Share reaction' }).getAttribute('aria-describedby')).toBeNull()
  })

  it('today (live_points off): no note and nothing about earning; Share reaction is not described by a note', async () => {
    const api = flowApi({ reactionIdentity: true })
    uploadTo(api)
    await screen.findByRole('button', { name: 'Share reaction' })
    await waitFor(() => expect(api.features).toHaveBeenCalled())
    await new Promise((r) => setTimeout(r, 20))
    expect(screen.queryByTestId('reaction-points-note')).toBeNull()
    expect(document.body.textContent ?? '').not.toMatch(/50\s*\/\s*50|creator points|earn/i)
    expect(screen.getByRole('button', { name: 'Share reaction' }).getAttribute('aria-describedby')).toBeNull()
    // The branded mark heads the screen.
    expect(within(screen.getByRole('heading', { name: 'Upload a reaction' })).getByTestId('splitpost-reaction-icon')).toBeTruthy()
  })

  it('live_points on: 50/50 with the original creator, 100% to you if the original or their account is voluntarily deleted', async () => {
    uploadTo(flowApi({ reactionIdentity: true, livePoints: true }))
    const note = await screen.findByTestId('reaction-points-note')
    expect(note.textContent).toBe(pointsNoteLive('Grace Ade'))
    expect(note.textContent).toBe(
      "Future eligible creator points from this reaction are shared 50/50 between you and Grace, or 100% to you if the original or Grace's account is voluntarily deleted.",
    )
    expect(note.dataset.engine).toBe('live_points')
    const share = screen.getByRole('button', { name: 'Share reaction' })
    expect(share.getAttribute('aria-describedby')).toBe(note.id)
  })

  it('Upload: with live_points the note sits above Share reaction; without it, none; the preview labels both pictures', async () => {
    vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => undefined)
    show(flowApi({ reactionIdentity: true, livePoints: true }), <UploadReaction original={videoOriginal} options={{ joining: true }} onShared={vi.fn()} onCancel={vi.fn()} measure={async () => 20_000} />)
    fireEvent.change(screen.getByTestId('reaction-upload-input'), { target: { files: [new File(['v'], 'mine.mp4', { type: 'video/mp4' })] } })
    const note = await screen.findByTestId('reaction-points-note')
    expect(note.textContent).toBe(pointsNoteLive('Grace Ade'))
    const share = screen.getByRole('button', { name: 'Share reaction' })
    expect(note.compareDocumentPosition(share) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    await waitFor(() => expect(screen.getByTestId('reaction-own-credit').textContent).toBe('Your reaction'))
    cleanup()
    show(flowApi({ reactionIdentity: true }), <UploadReaction original={videoOriginal} options={{ joining: true }} onShared={vi.fn()} onCancel={vi.fn()} measure={async () => 20_000} />)
    fireEvent.change(screen.getByTestId('reaction-upload-input'), { target: { files: [new File(['v'], 'mine.mp4', { type: 'video/mp4' })] } })
    await waitFor(() => expect(screen.getByTestId('reaction-own-credit').textContent).toBe('Your reaction'))
    expect(screen.queryByTestId('reaction-points-note')).toBeNull()
  })
})

describe('B3 audit: @ suggestions in the reaction text boxes', () => {
  const mentionApi = () =>
    ({
      livePointsInstalled: async () => true, // these databases have the engine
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

  it('a video reaction\'s caption (Upload, to a text original): @ offers people, puts the handle in place, and the reaction carries it', async () => {
    vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => undefined)
    const api = mentionApi()
    show(api, <UploadReaction original={textOriginal} options={{ joining: true }} onShared={vi.fn()} onCancel={vi.fn()} measure={async () => 20_000} />)
    fireEvent.change(screen.getByTestId('reaction-upload-input'), { target: { files: [new File(['v'], 'mine.mp4', { type: 'video/mp4' })] } })
    const box = (await screen.findByLabelText('Caption (optional)')) as HTMLTextAreaElement
    await choose(box, 'So true @mi')
    expect(api.mentionSuggestions).toHaveBeenLastCalledWith('mi')
    expect(box.value).toBe('So true @mia ')
    fireEvent.click(screen.getByRole('button', { name: 'Share reaction' }))
    await waitFor(() => expect(api.createReaction).toHaveBeenCalled())
    const call = (api.createReaction as ReturnType<typeof vi.fn>).mock.calls[0]
    expect(call[1]).toBe('So true @mia')
    // Always with the reactor's own video.
    expect(call[3]).toEqual({ uploadId: 'u1' })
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

describe('PR B (design_v3): the written reaction, quiet', () => {
  it('the reaction-led header, the words, then the original as a quiet quoted card: no tints, no REACTION badge, no divider', async () => {
    show(cardApi({ reactionIdentity: true, designV2: true, designV3: true }), <PostItem post={post(T)} />)
    // The card and its header each settle on the switches as they load: wait for both (a loaded CI runner can render
    // the card's v3 frame a tick before the header's style).
    await waitFor(() => {
      expect(screen.getByTestId('reaction-split-card').dataset.design).toBe('v3')
      expect(within(screen.getByTestId('reaction-split-card')).getByTestId('reaction-attribution-header').dataset.style).toBe('v3')
    })
    const card = screen.getByTestId('reaction-split-card')
    expect(within(card).getByTestId('reaction-attribution-header').dataset.style).toBe('v3')
    for (const id of ['reaction-split-reaction', 'reaction-split-divider', 'reaction-badge', 'original-badge']) expect(within(card).queryByTestId(id), id).toBeNull()
    expect(card.querySelector('.bg-reaction-tint, .bg-original-tint')).toBeNull()
    const original = within(card).getByTestId('reaction-split-original')
    expect(original.className).toBe('sp3-quote')
    expect(original.getAttribute('aria-label')).toBe('Original by Grace Ade')
    expect(within(original).getByTestId('reaction-original').textContent).toBe('Original post: The original')
    expect(within(original).getByTestId('reaction-original').getAttribute('href')).toBe(`/app/post/${O}`)
    expect(within(original).getByTestId('reaction-original-permalink').getAttribute('href')).toBe(`/app/post/${O}`)
    expect(within(original).getByRole('link', { name: 'Grace Ade' }).getAttribute('href')).toBe('/app/u/grace')
    // The words come before the original.
    expect(within(card).getByTestId('post-caption').compareDocumentPosition(original) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })
})
