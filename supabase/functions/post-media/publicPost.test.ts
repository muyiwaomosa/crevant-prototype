// Shared posts for people without an account (20270206000000): post-media/public-post.
import { describe, expect, it } from 'vitest'
import { handle, PUBLIC_POST_BODY_BYTES, VIDEO_LINK_SECONDS, type Deps, type RpcResult } from './handler.ts'

const ID = '00000000-0000-4000-8000-0000000000a1'
const M = '00000000-0000-4000-8000-0000000000c3'
const U = '00000000-0000-4000-8000-0000000000d4'
const row = (media: unknown) => ({ id: ID, body: 'Golden hour', created_at: '2027-01-02T00:00:00Z', edited: false, topic: 'Travel', username: 'maya', display_name: 'Maya', media })
const photo = { kind: 'photo', full_path: `${M}/${U}.jpg`, feed_path: `${M}/${U}-feed.jpg`, width: 900, height: 1200, description: 'A beach', bytes: 1000 }
const video = { kind: 'video', full_path: `${M}/${U}.mp4`, feed_path: `${M}/${U}-poster.jpg`, width: 720, height: 1280, description: null, bytes: 5000 }

function setup(reply: RpcResult) {
  const calls: unknown[] = []
  const signed: unknown[] = []
  const never = (what: string) => () => { throw new Error(`${what} must not be used`) }
  const deps = {
    verifyUser: never('verifyUser'), userRpc: never('userRpc'), upload: never('upload'), remove: never('remove'),
    serviceRpc: async (fn: string, body: unknown) => {
      calls.push([fn, body])
      return fn === 'svc_public_post' ? reply : { ok: true, data: null }
    },
    sign: async (paths: string[], seconds: number, bucket: string) => {
      signed.push([paths, seconds, bucket])
      return Object.fromEntries(paths.map((p) => [p, `/object/sign/${bucket}/${p}?token=t`]))
    },
    log: () => undefined,
  } as unknown as Deps
  const ask = (body: unknown, init: RequestInit = {}) => handle(new Request('http://x/public-post', { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body), ...init }), 'public-post', deps)
  return { calls, signed, ask, deps }
}

describe('post-media/public-post', () => {
  it('opens a shared photo post with no sign in: the words, the name and signed links, nothing else', async () => {
    const s = setup({ ok: true, data: row(photo) })
    const r = await s.ask({ id: ID, ref: '0123456789abcdef' })
    expect(r.status).toBe(200)
    expect(r.headers.get('cache-control')).toBe('no-store')
    expect(await r.json()).toEqual({
      id: ID, body: 'Golden hour', createdAt: '2027-01-02T00:00:00Z', edited: false, topic: 'Travel', username: 'maya', displayName: 'Maya',
      media: { kind: 'photo', src: `/object/sign/post-photos/${M}/${U}.jpg?token=t`, small: `/object/sign/post-photos/${M}/${U}-feed.jpg?token=t`, width: 900, height: 1200, description: 'A beach' },
    })
    expect(s.calls).toEqual([['svc_public_post', { p_post: ID, p_ref: '0123456789abcdef', p_count: true }]])
  })
  it('opens a video with its cover, for the members’ link time, and counts it in the delivery estimate', async () => {
    const s = setup({ ok: true, data: row(video) })
    expect((await (await s.ask({ id: ID })).json()).media).toMatchObject({ kind: 'video', src: `/object/sign/post-videos/${M}/${U}.mp4?token=t`, small: `/object/sign/post-videos/${M}/${U}-poster.jpg?token=t` })
    expect(s.signed).toEqual([[[`${M}/${U}.mp4`, `${M}/${U}-poster.jpg`], VIDEO_LINK_SECONDS, 'post-videos']])
    expect(s.calls.at(-1)).toEqual(['svc_video_links_issued', { p_links: 1, p_bytes: 5000 }])
  })
  it('for a chat app reading the link: the small picture only, no visit counted', async () => {
    const s = setup({ ok: true, data: row(video) })
    expect((await (await s.ask({ id: ID, preview: true })).json()).media).toMatchObject({ src: null, small: expect.stringContaining('-poster.jpg') })
    expect(s.calls).toEqual([['svc_public_post', { p_post: ID, p_ref: null, p_count: false }]])
    expect(s.signed[0]).toEqual([[`${M}/${U}-poster.jpg`], VIDEO_LINK_SECONDS, 'post-videos'])
  })
  it('a post of words, and a path that is not a media file, sign nothing', async () => {
    const words = setup({ ok: true, data: row(null) })
    expect((await (await words.ask({ id: ID })).json()).media).toBeNull()
    const odd = setup({ ok: true, data: row({ ...photo, full_path: '../../secret', feed_path: 'x' }) })
    expect((await (await odd.ask({ id: ID })).json()).media).toMatchObject({ src: null, small: null })
    expect([...words.signed, ...odd.signed]).toEqual([])
  })
  it('says the same for anything that can’t be opened, and never names the reason a post is closed', async () => {
    expect((await setup({ ok: false, status: 400, code: 'not_found' }).ask({ id: ID })).status).toBe(404)
    expect((await setup({ ok: false, status: 400, code: 'not_available' }).ask({ id: ID })).status).toBe(404)
    expect((await setup({ ok: false, status: 400, code: 'rate_limited' }).ask({ id: ID })).status).toBe(429)
    const broken = await setup({ ok: false, status: 500, code: 'relation "x" does not exist' }).ask({ id: ID })
    expect([broken.status, await broken.json()]).toEqual([502, { error: 'unknown' }])
    expect((await setup({ ok: true, data: { ...row(null), id: M } }).ask({ id: ID })).status).toBe(502)
  })
  it('before the database function exists, answers as unavailable so the page reads the words the older way', async () => {
    const r = await setup({ ok: false, status: 404, code: 'Could not find the function' }).ask({ id: ID })
    expect(r.status).toBe(503)
  })
  it('asks the database nothing for a bad or oversized request', async () => {
    const s = setup({ ok: true, data: row(photo) })
    for (const body of ['', 'x', '[]', {}, { id: 'nope' }, { id: [ID] }]) expect((await s.ask(body)).status).toBe(400)
    expect((await s.ask(JSON.stringify({ id: ID, pad: 'x'.repeat(PUBLIC_POST_BODY_BYTES) }))).status).toBe(400)
    expect((await s.ask(undefined as unknown as string, { method: 'GET', body: undefined })).status).toBe(405)
    expect(s.calls).toEqual([])
  })
  it('a member action still asks who is calling first', async () => {
    const s = setup({ ok: true, data: null })
    expect((await handle(new Request('http://x/links', { method: 'POST', body: JSON.stringify({ ids: [ID] }) }), 'links', s.deps)).status).toBe(401)
    expect(s.calls).toEqual([])
  })
})
