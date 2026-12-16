// SP-PRODUCT-004 3.3 (20270128300000): links for the clips of sequenced takes, signed as post videos are.
import { describe, expect, it } from 'vitest'
import { handle, type Deps, type RpcResult } from './handler.ts'

const TAKE = '00000000-0000-4000-8000-000000000001'
const U = '00000000-0000-4000-8000-0000000000aa'
const clip = (n: string) => ({ video: `${U}/00000000-0000-4000-8000-0000000000${n}.mp4`, poster: `${U}/00000000-0000-4000-8000-0000000000${n}-poster.jpg` })

function fakeDeps(rows: RpcResult) {
  const calls: Array<{ fn: string; body: Record<string, unknown> }> = []
  const signed: string[][] = []
  const deps = {
    log: () => undefined,
    verifyUser: async () => true,
    userRpc: async (_t: string, fn: string, body: Record<string, unknown>) => {
      calls.push({ fn, body })
      return rows
    },
    serviceRpc: async (fn: string, body: Record<string, unknown>) => {
      calls.push({ fn, body })
      return { ok: true, data: null }
    },
    sign: async (paths: string[]) => {
      signed.push(paths)
      return Object.fromEntries(paths.map((p) => [p, `/object/sign/post-videos/${p}?token=t`]))
    },
  } as unknown as Deps
  return { deps, calls, signed }
}
const post = (body: unknown, token = 'a.b.c') =>
  new Request('http://local/post-media/video-segment-links', { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: JSON.stringify(body) })

describe('video-segment-links', () => {
  it('signs the clips the database returns, keyed by take and piece, and counts them in the delivery estimate', async () => {
    const a = clip('01')
    const b = clip('02')
    const { deps, calls, signed } = fakeDeps({ ok: true, data: [
      { take_id: TAKE, piece: 1, video_path: a.video, poster_path: a.poster, has_poster: true, video_bytes: 1000 },
      { take_id: TAKE, piece: 3, video_path: b.video, poster_path: b.poster, has_poster: false, video_bytes: 500 },
    ] })
    const r = await handle(post({ ids: [TAKE, TAKE] }), 'video-segment-links', deps)
    expect(r.status).toBe(200)
    const out = (await r.json()) as { clips: Record<string, { src: string; poster: string | null }> }
    expect(Object.keys(out.clips).sort()).toEqual([`${TAKE}:1`, `${TAKE}:3`])
    expect(out.clips[`${TAKE}:1`].poster).toContain(a.poster)
    expect(out.clips[`${TAKE}:3`].poster).toBeNull()
    expect(calls[0]).toEqual({ fn: 'app_take_segment_videos', body: { p_takes: [TAKE] } })
    expect(signed[0]).toEqual([a.video, a.poster, b.video])
    expect(calls.at(-1)).toEqual({ fn: 'svc_video_links_issued', body: { p_links: 2, p_bytes: 1500 } })
  })

  it('never signs a path that is not a member video, or a piece out of range', async () => {
    const a = clip('01')
    const { deps, signed } = fakeDeps({ ok: true, data: [
      { take_id: TAKE, piece: 1, video_path: '../secret.mp4', poster_path: a.poster, has_poster: true },
      { take_id: TAKE, piece: 11, video_path: a.video, poster_path: a.poster, has_poster: true },
      { take_id: 'nope', piece: 1, video_path: a.video, poster_path: a.poster, has_poster: true },
    ] })
    const r = await handle(post({ ids: [TAKE] }), 'video-segment-links', deps)
    expect(await r.json()).toEqual({ clips: {} })
    expect(signed).toEqual([])
  })

  it('refuses bad requests and strangers before asking the database', async () => {
    const { deps, calls } = fakeDeps({ ok: true, data: [] })
    expect((await handle(post({ ids: ['x'] }), 'video-segment-links', deps)).status).toBe(400)
    expect((await handle(post({ ids: Array(101).fill(TAKE) }), 'video-segment-links', deps)).status).toBe(400)
    expect((await handle(post({}), 'video-segment-links', deps)).status).toBe(400)
    ;(deps as unknown as { verifyUser: () => Promise<boolean> }).verifyUser = async () => false
    expect((await handle(post({ ids: [TAKE] }), 'video-segment-links', deps)).status).toBe(401)
    expect(calls).toEqual([])
  })

  it('before the migration (the function is missing) it returns no clips', async () => {
    const { deps, signed } = fakeDeps({ ok: false, status: 404, code: 'not found' })
    const r = await handle(post({ ids: [TAKE] }), 'video-segment-links', deps)
    expect(r.status).toBe(200)
    expect(await r.json()).toEqual({ clips: {} })
    expect(signed).toEqual([])
  })
})

// SP-PRODUCT-004 (20270128400000): moderators see a reported take's pieces in order.
const REPORT = '00000000-0000-4000-8000-0000000000bb'
const modPost = (body: unknown) =>
  new Request('http://local/post-media/mod-take', { method: 'POST', headers: { Authorization: 'Bearer a.b.c' }, body: JSON.stringify(body) })

describe('mod-take', () => {
  it('asks the database as the caller, then signs only kept member clips, in the order given; text comes back as written', async () => {
    const a = clip('01')
    const { deps, calls, signed } = fakeDeps({ ok: true, data: [
      { piece: 1, placement: 'before', at_ms: null, duration_ms: null, body: 'Intro line', full_path: null, feed_path: null },
      { piece: 2, placement: 'after', at_ms: null, duration_ms: 4000, body: null, full_path: a.video, feed_path: a.poster },
      { piece: 3, placement: 'pause', at_ms: 1500, duration_ms: 2000, body: null, full_path: '../secret.mp4', feed_path: a.poster },
      { piece: 11, placement: 'after', body: 'out of range', full_path: null, feed_path: null },
    ] })
    const r = await handle(modPost({ report: REPORT }), 'mod-take', deps)
    expect(r.status).toBe(200)
    const out = (await r.json()) as { pieces: Array<{ piece: number; placement: string; body: string | null; video: { src: string; poster: string | null } | null }> }
    expect(calls[0]).toEqual({ fn: 'app_mod_report_segments', body: { p_report: REPORT } })
    expect(signed).toEqual([[a.video, a.poster]])
    expect(out.pieces.map((p) => p.piece)).toEqual([1, 2, 3])
    expect(out.pieces[0]).toMatchObject({ placement: 'before', body: 'Intro line', video: null })
    expect(out.pieces[1].video?.src).toContain(a.video)
    expect(out.pieces[1].video?.poster).toContain(a.poster)
    expect(out.pieces[2].video).toBeNull()
  })

  it('refuses a bad report id, passes on a refusal, and shows nothing before the migration', async () => {
    const none = fakeDeps({ ok: true, data: [] })
    expect((await handle(modPost({ report: 'nope' }), 'mod-take', none.deps)).status).toBe(400)
    expect(none.calls).toEqual([])
    const refused = fakeDeps({ ok: false, status: 403, code: 'not_moderator' })
    expect((await handle(modPost({ report: REPORT }), 'mod-take', refused.deps)).status).toBe(403)
    expect(refused.signed).toEqual([])
    const missing = fakeDeps({ ok: false, status: 404, code: 'not_found' })
    const m = await handle(modPost({ report: REPORT }), 'mod-take', missing.deps)
    expect(await m.json()).toEqual({ pieces: [] })
  })
})
