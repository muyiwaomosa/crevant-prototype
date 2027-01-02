// @vitest-environment jsdom
// A shared post for someone without an account (docs/SHARED-POSTS.md).
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import { readSharedPost, SharedPostView, type SharedPost } from './PublicPostPage'

afterEach(cleanup)
const ID = '00000000-0000-4000-8000-0000000000a1'
const REF = '0123456789abcdef'
const BASE = 'https://x.supabase.co/storage/v1'
const reply = (media: unknown) => ({ id: ID, body: 'Golden hour', createdAt: new Date().toISOString(), edited: false, topic: 'Travel', username: 'maya', displayName: 'Maya Lin', media })
const photo = { kind: 'photo', src: '/object/sign/post-photos/a/b.jpg?token=t', small: '/object/sign/post-photos/a/b-feed.jpg?token=t', width: 900, height: 1200, description: 'A beach at sunset' }
function client(fn: { data?: unknown; status?: number; down?: boolean }, older: unknown = { data: null, error: { message: 'not_found' } }) {
  const rpc = vi.fn(async () => older)
  const invoke = vi.fn(async () => (fn.data ? { data: fn.data, error: null } : { data: null, error: { context: fn.down ? undefined : new Response('{}', { status: fn.status }) } }))
  return { c: { functions: { invoke }, rpc } as unknown as SupabaseClient, rpc, invoke }
}

describe('reading a shared post', () => {
  it('gets the words and links to the whole picture', async () => {
    const s = client({ data: reply(photo) })
    expect(await readSharedPost(s.c, BASE, ID, REF)).toMatchObject({ kind: 'ok', post: { displayName: 'Maya Lin', media: { kind: 'photo', src: `${BASE}${photo.src}`, ratio: 0.75 } } })
    expect(s.invoke).toHaveBeenCalledWith('post-media/public-post', { body: { id: ID, ref: REF } })
    expect(s.rpc).not.toHaveBeenCalled()
  })
  it('takes no link from anywhere else', async () => {
    for (const src of ['https://example.com/x.jpg', '/object/sign/avatars/x.jpg', '/object/sign/post-videos/x.mp4', null])
      expect(await readSharedPost(client({ data: reply({ ...photo, src }) }).c, BASE, ID, null)).toMatchObject({ post: { media: 'members' } })
  })
  it('a closed post is closed, and a busy one says so, without asking twice', async () => {
    const gone = client({ status: 404 })
    expect(await readSharedPost(gone.c, BASE, ID, null)).toEqual({ kind: 'gone' })
    const busy = client({ status: 429 })
    expect(await readSharedPost(busy.c, BASE, ID, null)).toEqual({ kind: 'busy' })
    expect(gone.rpc).not.toHaveBeenCalled()
    expect(busy.rpc).not.toHaveBeenCalled()
  })
  it('falls back to the words alone where the newer way is missing or not answering', async () => {
    const older = { data: [{ id: ID, body: 'Golden hour', created_at: '2027-01-02T00:00:00Z', edited: false, has_photo: true, topic_label: null, author_username: 'maya', author_display_name: 'Maya' }], error: null }
    for (const fn of [{ status: 401 }, { status: 503 }, { down: true }])
      expect(await readSharedPost(client(fn, older).c, BASE, ID, null)).toMatchObject({ kind: 'ok', post: { body: 'Golden hour', media: 'members' } })
    expect(await readSharedPost(client({ status: 401 }).c, BASE, ID, null)).toEqual({ kind: 'gone' })
  })
})

describe('the page a visitor sees', () => {
  const post = (over: Partial<SharedPost> = {}): SharedPost => ({
    id: ID, body: 'Golden hour', createdAt: new Date().toISOString(), edited: false, topicLabel: 'Travel', username: 'maya', displayName: 'Maya Lin',
    media: { kind: 'photo', src: `${BASE}/p.jpg`, small: null, ratio: 0.75, description: 'A beach at sunset' }, ...over,
  })
  const show = (p: SharedPost, ref: string | null = REF) =>
    render(<MemoryRouter><SharedPostView state={{ kind: 'ok', post: p }} ref_={ref} memberPath={`/app/post/${ID}`} registrationOpen /></MemoryRouter>)

  it('shows the whole photo, the caption and the name, and how to join', () => {
    show(post())
    const img = screen.getByRole('img', { name: 'A beach at sunset' })
    expect(img.className).toContain('object-contain')
    expect(screen.getByRole('heading', { name: 'Maya Lin' })).toBeTruthy()
    expect(screen.getByText('Golden hour')).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Join Splitpost' }).getAttribute('href')).toBe(`/register/${REF}?next=${encodeURIComponent(`/app/post/${ID}`)}`)
    expect(screen.getByRole('link', { name: 'Sign in' }).getAttribute('href')).toBe(`/sign-in?next=${encodeURIComponent(`/app/post/${ID}`)}`)
    // Nothing of members' conversation, and no number.
    expect(screen.getByTestId('public-post').textContent).not.toMatch(/like|comment|view|reaction|\d+ /i)
  })
  it('plays a video with its cover, only when asked', () => {
    show(post({ body: '', media: { kind: 'video', src: `${BASE}/v.mp4`, small: `${BASE}/c.jpg`, ratio: 0.56, description: null } }))
    const v = screen.getByTestId('public-post-video') as HTMLVideoElement
    expect([v.controls, v.autoplay, v.getAttribute('poster'), v.getAttribute('aria-label')]).toEqual([true, false, `${BASE}/c.jpg`, 'Video by Maya Lin'])
    fireEvent.error(v)
    expect(screen.getByRole('status').textContent).toBe("The video didn't load. Refresh the page to try again.")
  })
  it('still says a picture is there when it could not be had', () => {
    show(post({ media: 'members' }))
    expect(screen.getByText(/Members can see it on Splitpost/)).toBeTruthy()
  })
})
