// @vitest-environment jsdom
// Splitpost v8.3: photos in comments (20270131980000), behind comment_photos (created off). The comment box gains a
// photo button only while the switch is on and the member may add photos; the thread shows each photo at its own
// shape and opens it full screen; photo-only comments read "Photo" where their words would be.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import type { ReactNode } from 'react'
import { AppApiError, safePhotoLinks, toConversation, type AppApi, type Conversation, type ConversationComment, type Features, type Post } from './api'
import { AppApiProvider } from './AppApiContext'
import { PostMetaProvider } from './content'
import { MediaProvider } from './media'
import { ConversationSection, CommentQuote, photoContext } from './conversations'
import { commentPhotoBox, commentText } from './commentPhotos'
import { ToastProvider } from '../components/ui'

// The browser's photo preparation (canvas) doesn't exist in jsdom: stand in for it.
vi.mock('./photoPrep', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./photoPrep')>()
  return {
    ...actual,
    preparePhoto: vi.fn(async (file: File) => {
      if (file.name.startsWith('huge')) throw new (await import('./api')).AppApiError('photo_original_too_large')
      const tall = file.name.startsWith('tall')
      return { blob: new Blob(['jpeg'], { type: 'image/jpeg' }), preview: 'blob:preview', width: tall ? 1080 : 1600, height: tall ? 1350 : 1200 }
    }),
  }
})

beforeEach(() => window.localStorage.clear())
afterEach(() => cleanup())

const P = '11111111-1111-4111-8111-111111111111'
const C1 = '22222222-2222-4222-8222-222222222222'
const C2 = '33333333-3333-4333-8333-333333333333'
const R1 = '44444444-4444-4444-8444-444444444444'
const ana = { id: 'a1', username: 'ana', displayName: 'Ana Ruiz' }
const ben = { id: 'b1', username: 'ben', displayName: 'Ben Ode' }
const grace = { id: 'g1', username: 'grace', displayName: 'Grace Ade' }
const post: Post = {
  id: P, author: grace, body: 'A post', createdAt: '2026-12-12T08:00:00Z', likeCount: 0, commentCount: 3, likedByMe: false, authorInMyClique: false, isMine: false,
}
const comment = (id: string, over: Partial<ConversationComment> = {}): ConversationComment => ({
  id, parentId: null, rootId: null, author: ana, replyTo: null, body: `Comment ${id.slice(0, 2)}`, createdAt: '2026-12-12T09:00:00Z', isMine: false, hidden: false, ...over,
})
const conv = (comments: ConversationComment[], over: Partial<Conversation> = {}): Conversation => ({
  postId: P, enabled: true, isCreator: false, state: 'none', readAt: '2026-12-12T11:00:00Z', unread: 0, pinnedId: null, comments, ...over,
})
const features = (over: Partial<Features>) =>
  vi.fn(async () => ({ ads: true, sharing: true, videoPosts: false, videoPlayback: true, photos: true, rewards: true, conversations: true, conversationsAvailable: true, ...over }) as Features)
const links = (ids: string[]) => Object.fromEntries(ids.map((id) => [id, { feed: `https://x.test/feed/${id}.jpg`, full: `https://x.test/full/${id}.jpg` }]))

function show(over: Partial<AppApi>, node: ReactNode) {
  const api = new Proxy({ photoStatus: async () => true, photoLinks: async () => ({}), ...over }, {
    get: (t, k: string) => (k in t ? t[k as keyof typeof t] : () => Promise.reject(new Error(`unexpected call: ${k}`))),
  }) as unknown as AppApi
  return render(
    <MemoryRouter initialEntries={['/app/post/p']}>
      <AppApiProvider api={api}>
        <ToastProvider>
          <MediaProvider>
            <PostMetaProvider>{node}</PostMetaProvider>
          </MediaProvider>
        </ToastProvider>
      </AppApiProvider>
    </MemoryRouter>,
  )
}
const pick = (name = 'photo.jpg') => {
  const input = screen.getAllByTestId('comment-photo-input')[0] as HTMLInputElement
  fireEvent.change(input, { target: { files: [new File(['x'], name, { type: 'image/jpeg' })] } })
}
const section = () => <ConversationSection post={post} onChanged={async () => undefined} />
const base = (over: Partial<AppApi> = {}) => ({
  features: features({ commentPhotos: true }),
  conversation: vi.fn(async () => conv([comment(C1)])),
  markConversationRead: vi.fn(async () => undefined),
  commentPhotoLinks: vi.fn(async (ids: string[]) => links(ids)),
  ...over,
})

describe('the photo button', () => {
  it('no photo button where the server does not name comment_photos (member Production before the release), or it is off, or photos are off', async () => {
    for (const f of [features({}), features({ commentPhotos: false }), features({ commentPhotos: true, conversations: false })]) {
      show(base({ features: f }), section())
      await screen.findByTestId('conversation-threads')
      expect(screen.queryByTestId('comment-photo-button')).toBeNull()
      cleanup()
    }
    show({ ...base(), photoStatus: async () => false }, section())
    await screen.findByTestId('conversation-threads')
    await new Promise((r) => setTimeout(r, 10))
    expect(screen.queryByTestId('comment-photo-button')).toBeNull()
  })

  it('on: a labelled photo button beside the box, and a one-time tip', async () => {
    show(base(), section())
    const button = await screen.findByTestId('comment-photo-button')
    expect(button.getAttribute('aria-label')).toBe('Add a photo')
    expect((await screen.findByTestId('comment-photo-tip')).textContent).toContain('New: add a photo')
    fireEvent.click(screen.getByText('Got it'))
    expect(screen.queryByTestId('comment-photo-tip')).toBeNull()
    cleanup()
    show(base(), section())
    await screen.findByTestId('comment-photo-button')
    expect(screen.queryByTestId('comment-photo-tip')).toBeNull()
  })
})

describe('adding a photo to a comment', () => {
  it('previews it with remove and an optional description, then uploads it and writes the comment with the words', async () => {
    const api = base({
      uploadCommentPhoto: vi.fn(async () => ({ uploadId: 'up-1', width: 1600, height: 1200 })),
      addCommentPhoto: vi.fn(async () => 'c-new'),
    })
    show(api, section())
    await screen.findByTestId('comment-photo-button')
    pick()
    const tray = await screen.findByTestId('comment-photo-tray')
    expect(tray.textContent).toContain('Photo added')
    expect(tray.textContent).toContain('Everyone who can see this post can see it.')
    expect(within(tray).getByTestId('comment-photo-preview').getAttribute('alt')).toBe('The photo you added')
    expect(within(tray).getByTestId('comment-photo-remove').getAttribute('aria-label')).toBe('Remove photo')
    fireEvent.click(within(tray).getByTestId('comment-photo-describe'))
    const input = screen.getByTestId('comment-photo-description-input')
    expect(screen.getByLabelText('Describe this photo for people who use screen readers')).toBe(input)
    fireEvent.change(input, { target: { value: 'A valley at dawn' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    fireEvent.change(screen.getByLabelText('Write a comment'), { target: { value: 'Same trail!' } })
    fireEvent.click(screen.getByRole('button', { name: 'Comment' }))
    await waitFor(() => expect(api.addCommentPhoto).toHaveBeenCalled())
    expect(api.uploadCommentPhoto).toHaveBeenCalledWith(expect.any(Blob), expect.any(AbortSignal))
    expect(api.addCommentPhoto).toHaveBeenCalledWith(P, 'Same trail!', expect.any(String), 'up-1', null, 'A valley at dawn')
    await waitFor(() => expect(screen.queryByTestId('comment-photo-tray')).toBeNull())
  })

  it('a photo alone may be sent (no words), and a reply can carry one too', async () => {
    const api = base({
      conversation: vi.fn(async () => conv([comment(C1)])),
      uploadCommentPhoto: vi.fn(async () => ({ uploadId: 'up-2', width: 1080, height: 1350 })),
      addCommentPhoto: vi.fn(async () => 'c-new'),
    })
    show(api, section())
    await screen.findByTestId('comment-photo-button')
    const send = screen.getByRole('button', { name: 'Comment' }) as HTMLButtonElement
    expect(send.disabled).toBe(true)
    pick('tall.jpg')
    await screen.findByTestId('comment-photo-tray')
    expect(send.disabled).toBe(false)
    fireEvent.click(send)
    await waitFor(() => expect(api.addCommentPhoto).toHaveBeenCalledWith(P, '', expect.any(String), 'up-2', null, null))
    // A reply: its own photo button, the parent named.
    fireEvent.click(await screen.findByTestId('comment-reply'))
    const box = await screen.findByTestId('reply-box')
    fireEvent.change(within(box).getByTestId('comment-photo-input'), { target: { files: [new File(['x'], 'photo.jpg', { type: 'image/jpeg' })] } })
    await within(box).findByTestId('comment-photo-tray')
    fireEvent.click(within(box).getByRole('button', { name: 'Reply' }))
    await waitFor(() => expect(api.addCommentPhoto).toHaveBeenLastCalledWith(P, '', expect.any(String), 'up-2', C1, null))
  })

  it('too large: the words stay, with Choose another photo and Not now', async () => {
    show(base({ uploadCommentPhoto: vi.fn(), addCommentPhoto: vi.fn() }), section())
    await screen.findByTestId('comment-photo-button')
    fireEvent.change(screen.getByLabelText('Write a comment'), { target: { value: 'Keep me' } })
    pick('huge.jpg')
    const note = await screen.findByTestId('comment-photo-error')
    expect(note.getAttribute('role')).toBe('alert')
    expect(note.textContent).toContain('That photo is too large')
    expect(note.textContent).toContain('Please choose one under 25 MB. Your words are still here.')
    expect(within(note).getByText('Choose another photo')).toBeTruthy()
    fireEvent.click(within(note).getByText('Not now'))
    expect(screen.queryByTestId('comment-photo-error')).toBeNull()
    expect((screen.getByLabelText('Write a comment') as HTMLTextAreaElement).value).toBe('Keep me')
  })

  it('the daily limit: Photo not sent, then Send words only writes the words alone', async () => {
    const api = base({
      uploadCommentPhoto: vi.fn(async () => Promise.reject(new AppApiError('comment_photo_limit'))),
      addCommentPhoto: vi.fn(),
      addConversationComment: vi.fn(async () => 'c-words'),
    })
    show(api, section())
    await screen.findByTestId('comment-photo-button')
    pick()
    await screen.findByTestId('comment-photo-tray')
    fireEvent.change(screen.getByLabelText('Write a comment'), { target: { value: 'Same trail!' } })
    fireEvent.click(screen.getByRole('button', { name: 'Comment' }))
    const note = await screen.findByTestId('comment-photo-error')
    expect(note.textContent).toContain('Photo not sent: daily limit reached')
    expect(note.textContent).toContain('You can add 20 photos to comments a day. Try again tomorrow, or send just your words.')
    // The tray says it; no second message under the box.
    expect(screen.queryAllByRole('alert')).toHaveLength(1)
    expect(api.addCommentPhoto).not.toHaveBeenCalled()
    fireEvent.click(within(note).getByTestId('comment-photo-words-only'))
    await waitFor(() => expect(api.addConversationComment).toHaveBeenCalledWith(P, 'Same trail!', expect.any(String)))
  })

  it('Cancel stops the upload: nothing is written and the photo stays in the tray', async () => {
    const api = base({
      uploadCommentPhoto: vi.fn((_b: Blob, signal?: AbortSignal) => new Promise<never>((_r, reject) => signal?.addEventListener('abort', () => reject(new AppApiError('cancelled'))))),
      addCommentPhoto: vi.fn(),
    })
    show(api, section())
    await screen.findByTestId('comment-photo-button')
    pick()
    await screen.findByTestId('comment-photo-tray')
    fireEvent.click(screen.getByRole('button', { name: 'Comment' }))
    const sending = await screen.findByTestId('comment-photo-sending')
    expect(sending.textContent).toContain('Sending photo…')
    expect(sending.textContent).toContain('Keep this screen open.')
    expect(within(sending).getByRole('progressbar').getAttribute('aria-label')).toBe('Sending photo')
    await act(async () => fireEvent.click(within(sending).getByTestId('comment-photo-cancel')))
    await screen.findByTestId('comment-photo-tray')
    expect(api.addCommentPhoto).not.toHaveBeenCalled()
    expect(screen.queryByTestId('comment-photo-error')).toBeNull()
    expect(screen.queryAllByRole('alert')).toHaveLength(0)
  })
})

describe('photos in the thread', () => {
  const photo = (w: number, h: number, description: string | null = null) => ({ kind: 'photo' as const, width: w, height: h, description })
  const thread = () => conv([
    comment(C1, { body: 'Same trail!', media: photo(1600, 1200, 'A valley at dawn') }),
    comment(C2, { author: ben, body: '', media: photo(1080, 1350) }),
    comment(R1, { parentId: C1, rootId: C1, replyTo: ana, author: ben, body: '', media: photo(1080, 1350) }),
  ])

  it('each photo at its own shape (landscape 200, portrait 148, a reply 140), lazy, with its description as the alt text, links in one batch', async () => {
    const linkRead = vi.fn(async (ids: string[]) => links(ids))
    const api = base({ conversation: vi.fn(async () => thread()), commentPhotoLinks: linkRead })
    show(api, section())
    await waitFor(() => expect(screen.getAllByTestId('comment-photo-open')).toHaveLength(3))
    const photoOf = (id: string) => within(screen.getAllByTestId('comment').find((r) => r.getAttribute('data-comment-id') === id)!).getByTestId('comment-photo')
    const photos = [photoOf(C1), photoOf(C2), photoOf(R1)]
    expect(photos.map((p) => [p.getAttribute('data-shape'), p.style.width])).toEqual([['landscape', '200px'], ['portrait', '148px'], ['portrait', '140px']])
    const imgs = photos.map((p) => p.querySelector('img')!)
    expect(imgs[0].getAttribute('alt')).toBe('A valley at dawn')
    expect(imgs[1].getAttribute('alt')).toBe('Photo by Ben Ode')
    expect(imgs[0].getAttribute('loading')).toBe('lazy')
    expect(imgs[0].getAttribute('src')).toBe(`https://x.test/feed/${C1}.jpg`)
    expect(within(photos[0]).getByTestId('comment-photo-alt')).toBeTruthy()
    expect(within(photos[1]).queryByTestId('comment-photo-alt')).toBeNull()
    expect(linkRead).toHaveBeenCalledTimes(1)
    expect([...linkRead.mock.calls[0][0]].sort()).toEqual([C1, C2, R1].sort())
    // A photo-only comment shows no empty words.
    const row = screen.getAllByTestId('comment').find((r) => r.getAttribute('data-comment-id') === C2)!
    expect(row.querySelector('p.whitespace-pre-wrap')).toBeNull()
  })

  it("a photo that can't load says so, with Try again", async () => {
    let answer: Record<string, { feed: string; full: string }> = {}
    const api = base({ conversation: vi.fn(async () => conv([comment(C1, { media: photo(1600, 1200) })])), commentPhotoLinks: vi.fn(async () => answer) })
    show(api, section())
    const failed = await screen.findByTestId('comment-photo-failed')
    expect(failed.textContent).toContain("This photo couldn't load")
    answer = links([C1])
    fireEvent.click(within(failed).getByText('Try again'))
    await screen.findByTestId('comment-photo-open')
  })

  it('a creator-hidden photo is dimmed, with the notice', async () => {
    show(base({ conversation: vi.fn(async () => conv([comment(C1, { hidden: true, isMine: true, media: photo(1600, 1200) })])) }), section())
    await screen.findByTestId('comment-photo-open')
    expect(screen.getByTestId('comment-hidden').textContent).toContain('Hidden by the creator: only you and they can see it')
    expect(screen.getByTestId('comment-photo').className).toContain('v8o-cph-dimmed')
  })

  it('opens full screen with Reply, Copy link and Report; Esc closes it and focus goes back', async () => {
    const api = base({ conversation: vi.fn(async () => thread()), features: features({ commentPhotos: true }) })
    show(api, section())
    await waitFor(() => expect(screen.getAllByTestId('comment-photo-open')).toHaveLength(3))
    const opener = within(screen.getAllByTestId('comment').find((r) => r.getAttribute('data-comment-id') === R1)!).getByTestId('comment-photo-open')
    expect(opener.getAttribute('aria-label')).toBe('Open the photo full screen: Photo by Ben Ode')
    opener.focus()
    fireEvent.click(opener)
    const viewer = await screen.findByTestId('comment-photo-viewer')
    expect(viewer.getAttribute('role')).toBe('dialog')
    expect(viewer.getAttribute('aria-modal')).toBe('true')
    expect(within(viewer).getByTestId('comment-photo-full').getAttribute('src')).toBe(`https://x.test/full/${R1}.jpg`)
    expect(viewer.textContent).toContain('replying to Ana on Grace')
    expect(viewer.textContent).toContain('Swipe down or press Esc to close')
    expect(within(viewer).getByTestId('comment-photo-reply')).toBeTruthy()
    expect(within(viewer).getByTestId('comment-photo-copy')).toBeTruthy()
    expect(document.activeElement).toBe(within(viewer).getByTestId('comment-photo-close'))
    fireEvent.keyDown(viewer, { key: 'Escape' })
    expect(screen.queryByTestId('comment-photo-viewer')).toBeNull()
    expect(document.activeElement).toBe(opener)
    // Reply from the viewer opens the reply box under that comment.
    fireEvent.click(screen.getAllByTestId('comment-photo-open')[0])
    fireEvent.click(within(await screen.findByTestId('comment-photo-viewer')).getByTestId('comment-photo-reply'))
    expect(screen.queryByTestId('comment-photo-viewer')).toBeNull()
    expect(await screen.findByTestId('reply-box')).toBeTruthy()
  })

  it('a downward swipe closes the viewer', async () => {
    show(base({ conversation: vi.fn(async () => thread()) }), section())
    await waitFor(() => expect(screen.getAllByTestId('comment-photo-open')).toHaveLength(3))
    fireEvent.click(screen.getAllByTestId('comment-photo-open')[0])
    const viewer = await screen.findByTestId('comment-photo-viewer')
    const pointer = (type: string, x: number, y: number) => fireEvent(viewer, new MouseEvent(type, { bubbles: true, clientX: x, clientY: y }))
    // A short or sideways drag keeps it open.
    pointer('pointerdown', 100, 100)
    pointer('pointerup', 220, 130)
    expect(screen.getByTestId('comment-photo-viewer')).toBeTruthy()
    pointer('pointerdown', 100, 100)
    pointer('pointermove', 105, 180)
    pointer('pointerup', 105, 260)
    expect(screen.queryByTestId('comment-photo-viewer')).toBeNull()
  })
})

describe('reading and labels', () => {
  it('app_conversation media: a photo with a usable shape, else none; absent reads as none', () => {
    const c = toConversation({ post_id: P, comments: [
      { id: C1, author: { id: 'a1', username: 'ana', display_name: 'Ana Ruiz' }, body: '', created_at: 'x', media: { kind: 'photo', width: 1080, height: 1350, description: null } },
      { id: C2, author: { id: 'a1', username: 'ana', display_name: 'Ana Ruiz' }, body: 'x', created_at: 'x', media: { kind: 'video', width: 1, height: 1 } },
      { id: R1, author: { id: 'a1', username: 'ana', display_name: 'Ana Ruiz' }, body: 'x', created_at: 'x' },
    ] })!
    expect(c.comments.map((x) => x.media)).toEqual([{ kind: 'photo', width: 1080, height: 1350, description: null }, null, null])
  })

  it('only signed post-photos links are kept', () => {
    expect(safePhotoLinks({ a: { feed: '/object/sign/post-photos/a-feed.jpg?t=1', full: '/object/sign/post-photos/a.jpg?t=1' }, b: { feed: 'https://evil.test/x', full: '/object/sign/post-photos/b.jpg' }, c: null }, 'https://s.test/storage/v1'))
      .toEqual({ a: { feed: 'https://s.test/storage/v1/object/sign/post-photos/a-feed.jpg?t=1', full: 'https://s.test/storage/v1/object/sign/post-photos/a.jpg?t=1' } })
  })

  it('a photo-only comment reads "Photo" where its words would be (quotes, Activity, Conversations)', () => {
    render(<p data-testid="t">{commentText('')}</p>)
    expect(screen.getByTestId('t').textContent?.trim()).toBe('Photo')
    cleanup()
    render(<p data-testid="t">{commentText('Words')}</p>)
    expect(screen.getByTestId('t').textContent).toBe('Words')
    cleanup()
    render(<MemoryRouter><CommentQuote author={ana} body="" createdAt="2026-12-12T09:00:00Z" /></MemoryRouter>)
    expect(screen.getByTestId('photo-only-label').textContent?.trim()).toBe('Photo')
  })

  it('the box a photo takes, and the viewer line', () => {
    expect(commentPhotoBox({ width: 4000, height: 1000 }, false)).toEqual({ width: 200, ratio: 1.91, shape: 'landscape' })
    expect(commentPhotoBox({ width: 1000, height: 3000 }, true)).toEqual({ width: 140, ratio: 0.8, shape: 'portrait' })
    expect(commentPhotoBox({ width: 1600, height: 1200 }, true).width).toBe(168)
    expect(photoContext(comment(C1), post)).toBe("on Grace's post")
    expect(photoContext(comment(R1, { rootId: C1, replyTo: ben }), { ...post, isMine: true })).toBe('replying to Ben on your post')
  })
})
