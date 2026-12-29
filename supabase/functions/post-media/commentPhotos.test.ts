// Splitpost v8.3 photos in comments (20270131980000): the post-media routes comment-photo (the upload, asked of the
// database first, then exactly the post photo steps) and comment-links (signed links for comment photos the caller may
// see, exactly as /links for posts).
import { describe, expect, it } from 'vitest'
import { handle, type Deps, type RpcResult } from './handler.ts'
import { syntheticPhoto } from './image.ts'

const U = '00000000-0000-4000-8000-0000000000aa'
const UP = '00000000-0000-4000-8000-0000000000b1'
const C1 = '00000000-0000-4000-8000-0000000000c1'
const C2 = '00000000-0000-4000-8000-0000000000c2'
const TOKEN = 'aaa.bbb.ccc'
const path = (id: string, feed = false) => `${U}/${id}${feed ? '-feed' : ''}.jpg`

function fakeDeps(answers: Record<string, RpcResult> = {}, opts: { verified?: boolean; sign?: 'ok' | 'fail'; upload?: boolean } = {}) {
  const userCalls: Array<{ fn: string; body: Record<string, unknown> }> = []
  const serviceCalls: Array<{ fn: string; body: Record<string, unknown> }> = []
  const uploads: string[] = []
  const signed: Array<{ paths: string[]; seconds: number }> = []
  const deps = {
    log: () => undefined,
    verifyUser: async (t: string) => (opts.verified ?? true) && t === TOKEN,
    userRpc: async (_t: string, fn: string, body: Record<string, unknown>) => {
      userCalls.push({ fn, body })
      return answers[fn] ?? { ok: true, data: null }
    },
    serviceRpc: async (fn: string, body: Record<string, unknown>) => {
      serviceCalls.push({ fn, body })
      return answers[fn] ?? { ok: true, data: null }
    },
    upload: async (p: string) => {
      uploads.push(p)
      return opts.upload ?? true
    },
    sign: async (paths: string[], seconds: number) => {
      signed.push({ paths, seconds })
      return opts.sign === 'fail' ? null : Object.fromEntries(paths.map((p) => [p, `/object/sign/post-photos/${p}?token=t`]))
    },
  } as unknown as Deps
  return { deps, userCalls, serviceCalls, uploads, signed }
}
const post = (route: string, body?: BodyInit, auth = true) =>
  new Request(`http://local/post-media/${route}`, {
    method: 'POST',
    headers: auth ? { Authorization: `Bearer ${TOKEN}` } : {},
    body,
  })
const begin: RpcResult = { ok: true, data: [{ upload_id: UP, full_path: path(UP), feed_path: path(UP, true) }] }

describe('comment-photo', () => {
  it('refuses anyone not signed in before asking anything', async () => {
    const { deps, userCalls, uploads } = fakeDeps()
    expect((await handle(post('comment-photo', syntheticPhoto(3), false), 'comment-photo', deps)).status).toBe(401)
    const unverified = fakeDeps({}, { verified: false })
    expect((await handle(post('comment-photo', syntheticPhoto(3)), 'comment-photo', unverified.deps)).status).toBe(401)
    expect(userCalls).toEqual([])
    expect(uploads).toEqual([])
  })

  it('asks the database first (as the caller); a refusal stores nothing and keeps its code', async () => {
    for (const [code, status] of [['photos_unavailable', 403], ['comment_photo_limit', 429], ['no_pilot_access', 403], ['something_else', 400]] as const) {
      const { deps, userCalls, serviceCalls, uploads } = fakeDeps({ app_comment_photo_ready: { ok: false, status: 400, code } })
      const r = await handle(post('comment-photo', syntheticPhoto(4)), 'comment-photo', deps)
      expect(r.status).toBe(status)
      expect(await r.json()).toEqual({ error: code === 'something_else' ? 'unknown' : code })
      expect(userCalls.map((c) => c.fn)).toEqual(['app_comment_photo_ready'])
      expect(serviceCalls).toEqual([])
      expect(uploads).toEqual([])
    }
  })

  it('then stores the photo exactly as a post photo: the shared begin, two fresh copies at the database paths, the stored re-check', async () => {
    const { deps, userCalls, serviceCalls, uploads } = fakeDeps({ app_photo_upload_begin: begin })
    const r = await handle(post('comment-photo', syntheticPhoto(5)), 'comment-photo', deps)
    expect(r.status).toBe(200)
    const body = (await r.json()) as { uploadId: string; width: number; height: number }
    expect(body.uploadId).toBe(UP)
    expect(body.width).toBeGreaterThan(0)
    expect(userCalls.map((c) => c.fn)).toEqual(['app_comment_photo_ready', 'app_photo_upload_begin'])
    expect(uploads).toEqual([path(UP), path(UP, true)])
    expect(serviceCalls.map((c) => c.fn)).toEqual(['svc_photo_upload_stored'])
  })

  it('keeps every photo check: the shared daily limit, a file that is not a JPEG, a body that is too large', async () => {
    const limited = fakeDeps({ app_photo_upload_begin: { ok: false, status: 400, code: 'photo_limit' } })
    expect((await handle(post('comment-photo', syntheticPhoto(6)), 'comment-photo', limited.deps)).status).toBe(429)
    expect(limited.uploads).toEqual([])
    const notJpeg = fakeDeps({ app_photo_upload_begin: begin })
    const r = await handle(post('comment-photo', new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8])), 'comment-photo', notJpeg.deps)
    expect(r.status).toBe(422)
    expect(notJpeg.uploads).toEqual([])
    const big = fakeDeps({ app_photo_upload_begin: begin })
    const huge = new Request('http://local/post-media/comment-photo', { method: 'POST', headers: { Authorization: `Bearer ${TOKEN}`, 'content-length': '2000000' }, body: new Uint8Array(10) })
    expect((await handle(huge, 'comment-photo', big.deps)).status).toBe(413)
    expect(big.uploads).toEqual([])
  })

  it('refuses a begin reply with paths the database did not choose', async () => {
    const { deps, uploads } = fakeDeps({ app_photo_upload_begin: { ok: true, data: [{ upload_id: UP, full_path: '../x.jpg', feed_path: path(UP, true) }] } })
    expect((await handle(post('comment-photo', syntheticPhoto(7)), 'comment-photo', deps)).status).toBe(502)
    expect(uploads).toEqual([])
  })
})

describe('comment-links', () => {
  const rows = (...ids: string[]) => ({ ok: true as const, data: ids.map((id) => ({ comment_id: id, full_path: path(id), feed_path: path(id, true) })) })
  const json = (v: unknown) => JSON.stringify(v)

  it('refuses anyone not signed in, and bad ids, before asking the database', async () => {
    const { deps, userCalls } = fakeDeps()
    expect((await handle(post('comment-links', json({ ids: [C1] }), false), 'comment-links', deps)).status).toBe(401)
    for (const body of [json({ ids: ['nope'] }), json({ ids: C1 }), json({}), 'not json', json({ ids: Array.from({ length: 101 }, () => C1) })]) {
      expect((await handle(post('comment-links', body), 'comment-links', deps)).status).toBe(400)
    }
    expect(userCalls).toEqual([])
  })

  it('answers nothing for an empty list without asking', async () => {
    const { deps, userCalls } = fakeDeps()
    const r = await handle(post('comment-links', json({ ids: [] })), 'comment-links', deps)
    expect(await r.json()).toEqual({ photos: {} })
    expect(userCalls).toEqual([])
  })

  it('signs only what the database returns for the caller, for an hour, keyed by comment', async () => {
    const { deps, userCalls, signed } = fakeDeps({ app_comment_photos: rows(C1) })
    const r = await handle(post('comment-links', json({ ids: [C1, C2, C1] })), 'comment-links', deps)
    expect(r.status).toBe(200)
    expect(userCalls).toEqual([{ fn: 'app_comment_photos', body: { p_comments: [C1, C2] } }])
    expect(signed).toEqual([{ paths: [path(C1), path(C1, true)], seconds: 3600 }])
    expect(await r.json()).toEqual({
      photos: { [C1]: { full: `/object/sign/post-photos/${path(C1)}?token=t`, feed: `/object/sign/post-photos/${path(C1, true)}?token=t` } },
      expiresIn: 3600,
    })
  })

  it('nothing visible: no signing at all', async () => {
    const { deps, signed } = fakeDeps({ app_comment_photos: rows() })
    expect(await (await handle(post('comment-links', json({ ids: [C1] })), 'comment-links', deps)).json()).toEqual({ photos: {} })
    expect(signed).toEqual([])
  })

  it('drops rows whose paths fail the photo pattern (never signs them)', async () => {
    const bad = { ok: true as const, data: [{ comment_id: C1, full_path: 'other/../x.jpg', feed_path: path(C1, true) }, { comment_id: C2, full_path: path(C2), feed_path: path(C2, true) }] }
    const { deps, signed } = fakeDeps({ app_comment_photos: bad })
    const r = (await (await handle(post('comment-links', json({ ids: [C1, C2] })), 'comment-links', deps)).json()) as { photos: Record<string, unknown> }
    expect(Object.keys(r.photos)).toEqual([C2])
    expect(signed[0].paths).toEqual([path(C2), path(C2, true)])
  })

  it('passes the database refusal on, and a Storage failure is 502', async () => {
    const refused = fakeDeps({ app_comment_photos: { ok: false, status: 400, code: 'no_pilot_access' } })
    expect((await handle(post('comment-links', json({ ids: [C1] })), 'comment-links', refused.deps)).status).toBe(403)
    const failing = fakeDeps({ app_comment_photos: rows(C1) }, { sign: 'fail' })
    const r = await handle(post('comment-links', json({ ids: [C1] })), 'comment-links', failing.deps)
    expect(r.status).toBe(502)
    expect(await r.json()).toEqual({ error: 'storage_unavailable' })
  })
})
