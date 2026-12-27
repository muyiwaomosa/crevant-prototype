// @vitest-environment jsdom
// SP-PRODUCT-005B (reaction_identity, founder brief Dec 18): the Splitpost reaction icon in the action row, the
// reaction identity line, the profile tile mark and Save in the row. Off, everything is exactly as before.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import type { ReactNode } from 'react'
import type { AppApi, Features, Post, PostMeta, PostReactionInfo } from './api'
import { AppApiProvider } from './AppApiContext'
import { PostMetaProvider } from './content'
import { PostItem } from './components'
import { PostReactionLines } from './reactions'
import { ProfileGrid } from './profileGrid'
import { REACTION_TIP_COPY, resetReactionTipForTests } from './reactionIcon'
import { ToastProvider } from '../components/ui'
import { VideoProvider } from './video'

beforeEach(() => {
  window.localStorage.clear()
  resetReactionTipForTests()
})
afterEach(() => cleanup())

const features = (over: Partial<Features>) =>
  vi.fn(async () => ({ ads: true, sharing: true, videoPosts: false, videoPlayback: true, photos: false, rewards: true, ...over }) as Features)

function Where() {
  const l = useLocation()
  return <span data-testid="where">{l.pathname + l.search}</span>
}

function show(over: Partial<AppApi>, node: ReactNode) {
  // Anything else the card asks for answers empty, so only what is under test matters.
  const api = new Proxy(over, {
    get: (t, k: string) => (k in t ? t[k as keyof AppApi] : async () => null),
  }) as AppApi
  return render(
    <MemoryRouter initialEntries={['/app']}>
      <AppApiProvider api={api}>
        <VideoProvider>
          <ToastProvider>
            <PostMetaProvider>
              <Routes>
                <Route path="/app" element={node} />
                <Route path="/app/new" element={<Where />} />
                <Route path="/app/post/:id" element={<Where />} />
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
  author: grace,
  body: 'An original thought',
  createdAt: '2026-12-12T10:00:00Z',
  likeCount: 0,
  commentCount: 0,
  likedByMe: false,
  authorInMyClique: false,
  isMine: false,
  ...over,
})
const info = (over: Partial<PostReactionInfo>): PostReactionInfo => ({ takes: 0, takeAllowed: false, reaction: null, ...over })
const meta = (saved: boolean) => ({ repostedByMe: false, repostCount: 0, savedByMe: saved }) as unknown as PostMeta

// Founder decision (Dec 27): a reaction is a video, so React is offered only while video posts are open.
const videoStatus = (enabled: boolean) => vi.fn(async () => ({ enabled, canTest: false, maxSeconds: 300, maxBytes: 1e9, maxSourceBytes: 1e9, dailyLimit: 10, postedToday: 0, memberCapBytes: 1e10, memberUsedBytes: 0 }))
const cardApi = (f: Partial<Features>, allowed = true, videos = true) => ({
  features: features({ reactions: true, reactionsAvailable: true, ...f }),
  videoStatus: videoStatus(videos),
  postReactions: vi.fn(async () => ({ [O]: info({ takeAllowed: allowed }) })),
  postMeta: vi.fn(async (ids: string[]) => Object.fromEntries(ids.map((id) => [id, meta(false)]))),
  save: vi.fn(async () => undefined),
  unsave: vi.fn(async () => undefined),
})

describe('005B: the reaction control on a card', () => {
  it('switch off: the React to this pill as today, and no reaction icon, identity line or tip', async () => {
    show(cardApi({}), <PostItem post={post(O)} />)
    const pill = await screen.findByRole('link', { name: 'React to this' })
    expect(pill.getAttribute('data-testid')).toBe('add-take')
    expect(screen.queryByTestId('react-icon')).toBeNull()
    expect(screen.queryByTestId('splitpost-reaction-icon')).toBeNull()
    expect(screen.queryByTestId('reaction-icon-tip')).toBeNull()
    expect(screen.getByTestId('post-actions').className).not.toMatch(/min-h-11/)
  })

  it('switch on: the Splitpost icon sits in the action row (named React, 44px, focusable), the pill is gone', async () => {
    show(cardApi({ reactionIdentity: true }), <PostItem post={post(O)} />)
    const icon = await screen.findByRole('link', { name: 'React' })
    expect(icon.getAttribute('data-testid')).toBe('react-icon')
    const row = screen.getByTestId('post-actions')
    expect(row.contains(icon)).toBe(true)
    expect(icon.className.split(/\s+/)).toEqual(expect.arrayContaining(['size-11', 'focus-visible:outline-[2.5px]', 'focus-visible:outline-accent-edge']))
    expect(within(icon).getByTestId('splitpost-reaction-icon').getAttribute('aria-hidden')).toBe('true')
    // The row is 44px tall from the start, so it never moves when the icon arrives.
    expect(row.className).toMatch(/\bmin-h-11\b/)
    expect(screen.queryByTestId('add-take')).toBeNull()
    expect(screen.queryByText('React to this')).toBeNull()
    // No points or earning claim beside it.
    expect(row.textContent ?? '').not.toMatch(/point|CP|earn|50\s*\/\s*50/i)
  })

  it('a reaction is a video (Dec 27): with video posts off, neither the React icon nor the pill is offered, on either switch', async () => {
    for (const f of [{}, { reactionIdentity: true }, { reactionIdentity: true, takeV2: true }, { takeV2: true }]) {
      const api = cardApi(f, true, false)
      show(api, <PostItem post={post(O)} />)
      await waitFor(() => expect(api.postReactions).toHaveBeenCalled())
      await waitFor(() => expect(api.videoStatus).toHaveBeenCalled())
      await new Promise((r) => setTimeout(r, 30))
      expect(screen.queryByTestId('react-icon')).toBeNull()
      expect(screen.queryByTestId('add-take')).toBeNull()
      expect(screen.queryByTestId('reaction-icon-tip')).toBeNull()
      cleanup()
    }
  })

  it('switch on: never on your own post, nor where the server does not allow a reaction', async () => {
    const own = cardApi({ reactionIdentity: true })
    show(own, <PostItem post={post(O, { isMine: true })} />)
    await waitFor(() => expect(own.postReactions).toHaveBeenCalled())
    await new Promise((r) => setTimeout(r, 30))
    expect(screen.queryByTestId('react-icon')).toBeNull()
    cleanup()
    const refused = cardApi({ reactionIdentity: true }, false)
    show(refused, <PostItem post={post(O)} />)
    await waitFor(() => expect(refused.postReactions).toHaveBeenCalled())
    await new Promise((r) => setTimeout(r, 30))
    expect(screen.queryByTestId('react-icon')).toBeNull()
  })

  for (const [name, f, tag] of [
    ['take_v2 off (the link to the reaction screen)', {}, 'A'],
    ['take_v2 on (the reaction screen straight away)', { takeV2: true }, 'BUTTON'],
  ] as const) {
    it(`switch on: the icon goes exactly where the pill goes, ${name}`, async () => {
      // Each control is used once the switches have loaded (before, every switch reads as off).
      const ready = async (id: string) => waitFor(() => {
        const el = screen.getByTestId(id)
        expect(el.tagName).toBe(tag)
        return el
      })
      show(cardApi(f), <PostItem post={post(O)} />)
      fireEvent.click(await ready('add-take'))
      const viaPill = (await screen.findByTestId('where')).textContent
      cleanup()
      show(cardApi({ ...f, reactionIdentity: true }), <PostItem post={post(O)} />)
      fireEvent.click(await ready('react-icon'))
      expect((await screen.findByTestId('where')).textContent).toBe(viaPill)
      expect(viaPill).toMatch(new RegExp(`^/app/new\\?take=${O}`))
    })
  }

  it('switch on: the first-use tip shows once, on one card only, and "Got it" puts it away for this account', async () => {
    const api = {
      ...cardApi({ reactionIdentity: true }),
      postReactions: vi.fn(async () => ({ [O]: info({ takeAllowed: true }), [T]: info({ takeAllowed: true }) })),
    }
    show(
      api,
      <>
        <PostItem post={post(O)} />
        <PostItem post={post(T)} />
      </>,
    )
    expect((await screen.findAllByTestId('react-icon')).length).toBe(2)
    const tips = await screen.findAllByTestId('reaction-icon-tip')
    expect(tips.length).toBe(1)
    expect(tips[0].textContent).toContain(REACTION_TIP_COPY)
    fireEvent.click(screen.getByRole('button', { name: 'Got it' }))
    await waitFor(() => expect(screen.queryByTestId('reaction-icon-tip')).toBeNull())
    cleanup()
    show(cardApi({ reactionIdentity: true }), <PostItem post={post(O)} />)
    await screen.findByTestId('react-icon')
    await new Promise((r) => setTimeout(r, 30))
    expect(screen.queryByTestId('reaction-icon-tip')).toBeNull()
  })
})

describe('005B: Save in the action row', () => {
  it('switch on: the bookmark is in the row with a 44px target and toggles through save and unsave, with no points copy', async () => {
    const api = cardApi({ reactionIdentity: true })
    show(api, <PostItem post={post(O)} />)
    const row = await screen.findByTestId('post-actions')
    const save = await within(row).findByRole('button', { name: 'Save' })
    expect(save.getAttribute('aria-pressed')).toBe('false')
    // The row gives Save a 44px target with the switch on.
    expect(row.className).toMatch(/\[&_\[data-testid=save-button\]\]:min-h-11/)
    expect(row.className).toMatch(/\[&_\[data-testid=save-button\]\]:min-w-11/)
    fireEvent.click(save)
    await waitFor(() => expect(api.save).toHaveBeenCalledWith(O))
    const saved = await within(row).findByRole('button', { name: /^Saved/ })
    expect(saved.getAttribute('aria-pressed')).toBe('true')
    expect(saved.querySelector('svg')?.getAttribute('class')).toMatch(/fill-current/)
    fireEvent.click(saved)
    await waitFor(() => expect(api.unsave).toHaveBeenCalledWith(O))
    expect(await within(row).findByRole('button', { name: 'Save' })).toBeTruthy()
    expect(row.textContent ?? '').not.toMatch(/point|earn/i)
  })
})

describe('005B: the identity a reaction carries', () => {
  const reactionApi = (on: boolean, reaction: PostReactionInfo['reaction']) => ({
    features: features({ reactionsAvailable: true, reactionIdentity: on }),
    postReactions: vi.fn(async () => ({ [T]: info({ reaction }) })),
  })
  const original = { id: O, author: grace, body: 'The original', createdAt: '2026-12-11T10:00:00Z', media: null }

  it('switch off: the attribution line as today, no identity line', async () => {
    show(reactionApi(false, { state: 'available', originalCreator: grace, original }), <PostReactionLines post={post(T, { author: rosa })} />)
    expect((await screen.findByTestId('reaction-attribution')).textContent).toContain('A reaction to a post by Grace Ade')
    expect(screen.queryByTestId('reaction-identity')).toBeNull()
  })

  it('switch on: "[mark] Rosa reacted to Grace", both names linking to their profiles, a Reaction label, and no split badge', async () => {
    show(reactionApi(true, { state: 'available', originalCreator: grace, original }), <PostReactionLines post={post(T, { author: rosa })} />)
    const line = await screen.findByTestId('reaction-identity')
    expect(line.textContent).toContain('Rosa Diaz reacted to Grace Ade')
    expect(within(line).getByTestId('reaction-label').textContent).toBe('Reaction')
    expect(within(line).getByTestId('splitpost-reaction-icon')).toBeTruthy()
    expect(within(line).getByRole('link', { name: 'Rosa Diaz' }).getAttribute('href')).toBe('/app/u/rosa')
    expect(within(line).getByRole('link', { name: 'Grace Ade' }).getAttribute('href')).toBe('/app/u/grace')
    expect(screen.queryByTestId('reaction-attribution')).toBeNull()
    expect(line.textContent ?? '').not.toMatch(/50|point|earn|split/i)
    // The original still shows beneath it.
    expect(screen.getByTestId('reaction-original').getAttribute('href')).toBe(`/app/post/${O}`)
  })

  it('switch on, original gone: still names its creator, with the unavailable message', async () => {
    show(reactionApi(true, { state: 'removed', originalCreator: grace, original: null }), <PostReactionLines post={post(T, { author: rosa })} />)
    const line = await screen.findByTestId('reaction-identity')
    expect(line.textContent).toContain('Rosa Diaz reacted to Grace Ade')
    expect(screen.getByTestId('reaction-original-gone').textContent).toBe('The original post is no longer available.')
  })

  it('switch on, original and its creator not visible: "reacted to a post", never a name', async () => {
    show(reactionApi(true, { state: 'unavailable', originalCreator: null, original: null }), <PostReactionLines post={post(T, { author: rosa })} />)
    const line = await screen.findByTestId('reaction-identity')
    expect(line.textContent).toContain('Rosa Diaz reacted to a post')
    expect(within(line).getAllByRole('link').length).toBe(1)
    expect(screen.getByTestId('reaction-original-gone').textContent).toBe("The original post isn't available.")
  })
})

describe('005B: profile grid tiles', () => {
  const gridApi = (on: boolean) => ({
    features: features({ reactionsAvailable: true, reactionIdentity: on }),
    postReactions: vi.fn(async () => ({
      [T]: info({ reaction: { state: 'removed' as const, originalCreator: grace, original: null } }),
      [O]: info({}),
    })),
  })
  const posts = [post(T, { author: rosa, body: 'My reaction' }), post(O, { author: rosa, body: 'An original' })]

  it('switch off: the reaction tile keeps its quote mark', async () => {
    show(gridApi(false), <ProfileGrid posts={posts} loadOlder={async () => []} listKey="rosa:posts" />)
    expect(await screen.findByTestId('grid-tile-take')).toBeTruthy()
    expect(screen.queryByTestId('grid-tile-reaction')).toBeNull()
  })

  it('switch on: only the reaction tile carries the Splitpost reaction mark in its corner', async () => {
    show(gridApi(true), <ProfileGrid posts={posts} loadOlder={async () => []} listKey="rosa:posts" />)
    const mark = await screen.findByTestId('grid-tile-reaction')
    const tiles = screen.getAllByTestId('grid-tile')
    expect(tiles[0].contains(mark)).toBe(true)
    expect(within(mark).getByTestId('splitpost-reaction-icon')).toBeTruthy()
    expect(within(tiles[1]).queryByTestId('grid-tile-reaction')).toBeNull()
    expect(screen.queryByTestId('grid-tile-take')).toBeNull()
  })

  // Tailwind spacing: one step is 4px ("top-1.5" 6px, "size-6" 24px, "pt-8" 32px).
  const px = (cls: string, prefix: string) => {
    const m = cls.split(/\s+/).filter((c) => c.startsWith(prefix)).pop()
    return m ? Number(m.slice(prefix.length)) * 4 : null
  }
  for (const on of [false, true]) {
    it(`switch ${on ? 'on' : 'off'}: a text reaction tile's first line starts below the corner badge, never under it`, async () => {
      show(gridApi(on), <ProfileGrid posts={posts} loadOlder={async () => []} listKey="rosa:posts" />)
      const badge = await screen.findByTestId(on ? 'grid-tile-reaction' : 'grid-tile-take')
      const [reaction, plain] = screen.getAllByTestId('grid-tile')
      const badges = within(reaction).getByTestId('grid-tile-badges')
      const badgeBottom = px(badges.className, 'top-')! + px(badge.className, 'size-')!
      const box = within(reaction).getByTestId('grid-tile-text-box')
      expect(px(box.className, 'pt-') ?? px(box.className, 'p-')!).toBeGreaterThanOrEqual(badgeBottom)
      expect(within(reaction).getByTestId('grid-tile-text').className).toContain('line-clamp-4')
      // A tile without a badge keeps its full text area.
      const plainBox = within(plain).getByTestId('grid-tile-text-box')
      expect(px(plainBox.className, 'pt-')).toBeNull()
      expect(within(plain).getByTestId('grid-tile-text').className).toContain('line-clamp-5')
    })
  }
})
