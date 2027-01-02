import { beforeAll, describe, expect, it } from 'vitest'
import { handle, PICTURE_SECONDS, RUN_BUDGET_MS, TTL_SECONDS, type Deps, type RpcResult } from './handler.ts'
import { toBase64Url, vapidKeys, type Vapid } from './webpush.ts'

const KEY = 'k'.repeat(40)
let vapid: Vapid
let p256dh: string
beforeAll(async () => {
  vapid = await vapidKeys('BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8', 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw')
  p256dh = vapid.publicKey
})
const device = (id: string, endpoint = `https://fcm.googleapis.com/fcm/send/${id}`) => ({ id, endpoint, p256dh, auth: toBase64Url(new Uint8Array(16)) })
const message = (over = {}) => ({ title: 'Theo reacted to your post', body: 'Tap to watch the reaction.', url: '/app/post/1', tag: 'a'.repeat(32), ...over })

function setup(claim: RpcResult, status: (endpoint: string) => number = () => 201) {
  const calls: Array<{ fn: string; body: Record<string, unknown> }> = []
  const posts: Array<{ endpoint: string; headers: Record<string, string>; size: number }> = []
  const logs: string[] = []
  let t = 1_800_000_000_000
  const deps: Deps = {
    serviceRpc: async (fn, body) => {
      calls.push({ fn, body })
      return fn === 'svc_push_claim' ? claim : { ok: true, data: 1 }
    },
    post: async (endpoint, headers, body) => {
      posts.push({ endpoint, headers, size: body.length })
      return status(endpoint)
    },
    sign: async () => null,
    vapid,
    workerKeyMatches: (k) => k === KEY,
    now: () => t,
    log: (event, detail) => logs.push(JSON.stringify({ event, ...detail })),
  }
  const run = (init: RequestInit = { method: 'POST', headers: { 'x-push-worker-key': KEY } }, action = 'run') => handle(new Request('http://x/run', init), action, deps)
  return { calls, posts, logs, run, deps, later: (ms: number) => (t += ms) }
}
const on = (sends: unknown[]): RpcResult => ({ ok: true, data: { state: 'on', sends } })

describe('push-notifications/run', () => {
  it('answers only the worker key, only POST, only run', async () => {
    const s = setup(on([]))
    expect((await s.run({ method: 'POST' })).status).toBe(401)
    expect((await s.run({ method: 'POST', headers: { 'x-push-worker-key': 'wrong' } })).status).toBe(401)
    expect((await s.run({ method: 'GET', headers: { 'x-push-worker-key': KEY } })).status).toBe(405)
    expect((await s.run(undefined, 'other')).status).toBe(404)
    expect(s.calls).toEqual([])
  })
  it('sends nothing while the switch is off, and still says which public key browsers need', async () => {
    const s = setup({ ok: true, data: { state: 'off', sends: [] } })
    const r = await s.run()
    expect(await r.json()).toEqual({ state: 'off', sent: 0, failed: 0, gone: 0, late: 0 })
    expect(s.calls).toEqual([{ fn: 'svc_push_claim', body: { p_public_key: vapid.publicKey } }])
    expect(s.posts).toEqual([])
  })
  it('sends each message to each of the member’s browsers, encrypted, and logs only counts', async () => {
    const s = setup(on([{ devices: [device('one'), device('two', 'https://web.push.apple.com/two')], messages: [message(), message({ tag: 'day', title: 'Your day on Splitpost' })] }]))
    expect(await (await s.run()).json()).toMatchObject({ state: 'on', sent: 4 })
    expect(s.posts).toHaveLength(4)
    for (const p of s.posts) {
      expect(p.headers).toMatchObject({ 'Content-Encoding': 'aes128gcm', TTL: String(TTL_SECONDS) })
      expect(p.headers.Authorization).toMatch(/^vapid t=.+, k=B/)
      expect(p.size).toBeGreaterThan(86)
    }
    expect(s.posts.map((p) => p.headers.Topic).sort()).toEqual(['a'.repeat(32), 'a'.repeat(32), 'day', 'day'])
    expect(s.logs.join()).not.toMatch(/Theo|fcm|apple|vapid/)
  })
  it('forgets a browser its push service says is gone, and keeps one that only failed', async () => {
    const s = setup(on([{ devices: [device('gone'), device('busy'), device('fine')], messages: [message()] }]), (e) => (e.endsWith('gone') ? 410 : e.endsWith('busy') ? 503 : 201))
    expect(await (await s.run()).json()).toMatchObject({ sent: 1, failed: 1, gone: 1 })
    expect(s.calls[1]).toEqual({ fn: 'svc_push_gone', body: { p_devices: ['gone'] } })
  })
  it('never posts to an address that is not a push service', async () => {
    const s = setup(on([{ devices: [device('x', 'https://example.com/x')], messages: [message()] }]))
    expect(await (await s.run()).json()).toMatchObject({ sent: 0, failed: 1 })
    expect(s.posts).toEqual([])
  })
  it('stops in time for the schedule', async () => {
    const s = setup(on([{ devices: Array.from({ length: 40 }, (_, i) => device(`d${i}`)), messages: [message()] }]))
    const post = s.deps.post
    s.deps.post = async (...a) => {
      s.later(RUN_BUDGET_MS)
      return post(...a)
    }
    const r = (await (await s.run()).json()) as { sent: number; late: number }
    expect(r.late).toBeGreaterThan(0)
    expect(r.sent + r.late).toBe(40)
  })
  it('says so when the database cannot be asked', async () => {
    const s = setup({ ok: false, status: 500, code: 'rpc_failed' })
    expect((await s.run()).status).toBe(503)
    expect(s.posts).toEqual([])
  })

  describe('the picture of the post', () => {
    const A = '00000000-0000-4000-8000-0000000000a1'
    const B = '00000000-0000-4000-8000-0000000000b2'
    const M = '00000000-0000-4000-8000-0000000000c3'
    const photo = `${M}/${A}-feed.jpg`
    const cover = `${M}/${B}-poster.jpg`
    /** What each browser would read, without the encryption. */
    function pictures(rows: unknown, messages: unknown[], sign?: Deps['sign']) {
      const s = setup(on([{ devices: [device('one')], messages }]))
      const signed: unknown[] = []
      const rpc = s.deps.serviceRpc
      s.deps.serviceRpc = async (fn, body) => {
        if (fn !== 'svc_push_pictures') return rpc(fn, body)
        s.calls.push({ fn, body })
        return rows as RpcResult
      }
      s.deps.sign = sign ?? (async (bucket, paths, seconds) => {
        signed.push([bucket, paths, seconds])
        return Object.fromEntries(paths.map((x) => [x, `https://x.supabase.co/storage/v1/object/sign/${bucket}/${x}?token=${'t'.repeat(300)}`]))
      })
      return { ...s, signed }
    }
    const rows = { ok: true, data: [{ post_id: A, kind: 'photo', path: photo }, { post_id: B, kind: 'video', path: cover }] }

    it('goes with a message that opens the post, as a link that outlives a phone that is off', async () => {
      const s = pictures(rows, [message({ tag: 'photo', url: `/app/post/${A}?comment=${B}` }), message({ tag: 'video', url: `/app/post/${B}` }), message({ tag: 'activity', url: '/app/activity' })])
      expect(await (await s.run()).json()).toMatchObject({ sent: 3 })
      expect(s.calls.filter((c) => c.fn === 'svc_push_pictures')).toEqual([{ fn: 'svc_push_pictures', body: { p_posts: [A, B] } }])
      expect(s.signed).toEqual([['post-photos', [photo], PICTURE_SECONDS], ['post-videos', [cover], PICTURE_SECONDS]])
      expect(PICTURE_SECONDS).toBeGreaterThan(TTL_SECONDS)
      // Messages go out at the same time, so they can arrive in any order: each is found by its topic.
      const size = Object.fromEntries(s.posts.map((p) => [p.headers.Topic, p.size]))
      expect(Object.keys(size).sort()).toEqual(['activity', 'photo', 'video'])
      expect(size.photo).toBeGreaterThan(size.activity + 300)
      expect(size.video).toBeGreaterThan(size.activity + 300)
    })
    it('is not asked for when nothing opens a post (hidden names and words, or a summary)', async () => {
      const s = pictures(rows, [message({ url: '/app/activity' }), message({ url: '/app' })])
      await s.run()
      expect(s.calls.some((c) => c.fn === 'svc_push_pictures')).toBe(false)
    })
    it('never holds a message back: missing function, no link, a path that is not a small picture, an error', async () => {
      const m = [message({ url: `/app/post/${A}` })]
      for (const s of [
        pictures({ ok: false, status: 404, code: 'rpc_failed' }, m),
        pictures(rows, m, async () => null),
        pictures(rows, m, async () => { throw new Error('x') }),
        pictures({ ok: true, data: [{ post_id: A, kind: 'photo', path: `${M}/${A}.jpg` }, { post_id: A, kind: 'video', path: '../x-poster.jpg' }, null] }, m),
      ]) expect(await (await s.run()).json()).toMatchObject({ sent: 1, failed: 0 })
    })
  })
})
