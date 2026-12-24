// SP-PRODUCT-007 posters for existing videos (20270130700000): the keyed poster-backfill route the founder's Staging
// poster workflow calls. Staging and local only, the sample media key, the database chooses every video and path.
import { describe, expect, it } from 'vitest'
import { handle, POSTER_BACKFILL_LINK_SECONDS, posterBackfillAllowedFor, productionPosterBackfillFor, productionPosterPhrase, type Deps, type RpcResult } from './handler.ts'
import { memberFunctionRole } from '../_shared/policy.ts'
import { syntheticPhoto } from './image.ts'

const U = '00000000-0000-4000-8000-0000000000aa'
const ID1 = '00000000-0000-4000-8000-000000000001'
const ID2 = '00000000-0000-4000-8000-000000000002'
const row = (id: string) => ({ upload_id: id, video_path: `${U}/${id}.mp4`, poster_path: `${U}/${id}-poster.jpg` })
const KEY = 'k'.repeat(40)

function fakeDeps(list: RpcResult, opts: { allowed?: boolean; stored?: RpcResult; upload?: boolean } = {}) {
  const calls: Array<{ fn: string; body: Record<string, unknown> }> = []
  const uploads: Array<{ path: string; bucket: unknown; type: unknown; upsert: unknown; bytes: number }> = []
  const signed: Array<{ paths: string[]; seconds: number; bucket: unknown }> = []
  const deps = {
    log: () => undefined,
    posterBackfillAllowed: opts.allowed ?? true,
    sampleKeyMatches: (k: string) => k === KEY,
    verifyUser: async () => {
      throw new Error('no member is verified on this route')
    },
    userRpc: async () => {
      throw new Error('no member call on this route')
    },
    serviceRpc: async (fn: string, body: Record<string, unknown>) => {
      calls.push({ fn, body })
      return fn === 'svc_videos_without_poster' ? list : (opts.stored ?? { ok: true, data: null })
    },
    sign: async (paths: string[], seconds: number, bucket: unknown) => {
      signed.push({ paths, seconds, bucket })
      return Object.fromEntries(paths.map((p) => [p, `/object/sign/post-videos/${p}?token=t`]))
    },
    upload: async (path: string, bytes: Uint8Array, bucket: unknown, type: unknown, upsert: unknown) => {
      uploads.push({ path, bucket, type, upsert, bytes: bytes.length })
      return opts.upload ?? true
    },
  } as unknown as Deps
  return { deps, calls, uploads, signed }
}
const req = (headers: Record<string, string>, body?: BodyInit) =>
  new Request('http://local/post-media/poster-backfill', { method: 'POST', headers: { 'x-sample-media-key': KEY, ...headers }, body })
const jpeg = syntheticPhoto(7)

describe('poster-backfill', () => {
  it('is allowed on the Staging project and local Supabase only, never on the member Production project', () => {
    expect(posterBackfillAllowedFor(memberFunctionRole('https://kpudeppgokpjhvaqrprn.supabase.co'))).toBe(true)
    expect(posterBackfillAllowedFor(memberFunctionRole('http://127.0.0.1:54321'))).toBe(true)
    expect(memberFunctionRole('https://brfdqkondnnzsguailcc.supabase.co')).toBe('member-production')
    expect(posterBackfillAllowedFor(memberFunctionRole('https://brfdqkondnnzsguailcc.supabase.co'))).toBe(false)
    expect(posterBackfillAllowedFor(memberFunctionRole('https://hmrliwoychnqrbbydorg.supabase.co'))).toBe(false)
    expect(posterBackfillAllowedFor(null)).toBe(false)
  })

  it('refuses where it is not allowed (member Production) before looking at the key', async () => {
    const { deps, calls } = fakeDeps({ ok: true, data: [row(ID1)] }, { allowed: false })
    const r = await handle(req({ 'x-poster-step': 'list', 'x-poster-limit': '5' }), 'poster-backfill', deps)
    expect(r.status).toBe(404)
    expect(calls).toEqual([])
    const missing = fakeDeps({ ok: true, data: [] })
    delete (missing.deps as { posterBackfillAllowed?: boolean }).posterBackfillAllowed
    expect((await handle(req({ 'x-poster-step': 'list', 'x-poster-limit': '1' }), 'poster-backfill', missing.deps)).status).toBe(404)
  })

  it('refuses without the exact sample media key, touching nothing', async () => {
    const { deps, calls } = fakeDeps({ ok: true, data: [row(ID1)] })
    const r = await handle(req({ 'x-sample-media-key': 'wrong', 'x-poster-step': 'list', 'x-poster-limit': '5' }), 'poster-backfill', deps)
    expect(r.status).toBe(401)
    expect(calls).toEqual([])
  })

  it('lists at most ten, signs each video for ten minutes in the post-videos bucket, and never a path the database did not choose', async () => {
    const { deps, calls, signed } = fakeDeps({ ok: true, data: [row(ID1), { ...row(ID2), video_path: '../secret.mp4' }, { ...row(ID2), poster_path: `${U}/other-poster.jpg` }] })
    const r = await handle(req({ 'x-poster-step': 'list', 'x-poster-limit': '5' }), 'poster-backfill', deps)
    expect(r.status).toBe(200)
    const out = (await r.json()) as { videos: Array<{ uploadId: string; src: string }>; expiresIn: number }
    expect(out.videos).toEqual([{ uploadId: ID1, src: `/object/sign/post-videos/${U}/${ID1}.mp4?token=t` }])
    expect(out.expiresIn).toBe(POSTER_BACKFILL_LINK_SECONDS)
    expect(calls).toEqual([{ fn: 'svc_videos_without_poster', body: { p_limit: 5 } }])
    expect(signed).toEqual([{ paths: [`${U}/${ID1}.mp4`], seconds: 600, bucket: 'post-videos' }])
    for (const limit of ['0', '11', '2.5', 'x', '']) {
      expect((await handle(req({ 'x-poster-step': 'list', 'x-poster-limit': limit }), 'poster-backfill', deps)).status).toBe(400)
    }
  })

  it('stores one frame: asks the database again, encodes with the photo checks, writes the chosen poster path, records it', async () => {
    const { deps, calls, uploads } = fakeDeps({ ok: true, data: [row(ID1)] })
    const r = await handle(req({ 'x-poster-step': 'store', 'x-upload-id': ID1 }, jpeg as unknown as BodyInit), 'poster-backfill', deps)
    expect(r.status).toBe(200)
    const out = (await r.json()) as { ok: boolean; bytes: number }
    expect(out.ok).toBe(true)
    expect(out.bytes).toBeGreaterThan(0)
    expect(out.bytes).toBeLessThanOrEqual(200 * 1024)
    expect(calls[0]).toEqual({ fn: 'svc_videos_without_poster', body: { p_limit: 1, p_upload: ID1 } })
    expect(uploads).toEqual([{ path: `${U}/${ID1}-poster.jpg`, bucket: 'post-videos', type: 'image/jpeg', upsert: true, bytes: out.bytes }])
    expect(calls[1]).toEqual({ fn: 'svc_video_poster_stored', body: { p_upload: ID1, p_bytes: out.bytes } })
  })

  it('stores nothing for a video that already has a poster or is gone, or for something that is not a JPEG', async () => {
    const gone = fakeDeps({ ok: true, data: [] })
    expect((await handle(req({ 'x-poster-step': 'store', 'x-upload-id': ID1 }, jpeg as unknown as BodyInit), 'poster-backfill', gone.deps)).status).toBe(404)
    expect(gone.uploads).toEqual([])
    const other = fakeDeps({ ok: true, data: [row(ID2)] })
    expect((await handle(req({ 'x-poster-step': 'store', 'x-upload-id': ID1 }, jpeg as unknown as BodyInit), 'poster-backfill', other.deps)).status).toBe(404)
    expect(other.uploads).toEqual([])
    const notJpeg = fakeDeps({ ok: true, data: [row(ID1)] })
    expect((await handle(req({ 'x-poster-step': 'store', 'x-upload-id': ID1 }, new Uint8Array([1, 2, 3, 4]) as unknown as BodyInit), 'poster-backfill', notJpeg.deps)).status).toBe(422)
    expect(notJpeg.calls).toEqual([])
    const badId = fakeDeps({ ok: true, data: [row(ID1)] })
    expect((await handle(req({ 'x-poster-step': 'store', 'x-upload-id': 'nope' }, jpeg as unknown as BodyInit), 'poster-backfill', badId.deps)).status).toBe(400)
    expect((await handle(req({ 'x-poster-step': 'play' }), 'poster-backfill', badId.deps)).status).toBe(400)
  })

  it('a poster the database refuses to record (one was added meanwhile) is reported, never retried as a replacement', async () => {
    const { deps, calls } = fakeDeps({ ok: true, data: [row(ID1)] }, { stored: { ok: false, status: 400, code: 'not_found' } })
    const r = await handle(req({ 'x-poster-step': 'store', 'x-upload-id': ID1 }, jpeg as unknown as BodyInit), 'poster-backfill', deps)
    expect(r.status).toBe(400)
    expect(await r.json()).toEqual({ error: 'not_found' })
    expect(calls.filter((c) => c.fn === 'svc_video_poster_stored')).toHaveLength(1)
  })

  describe('member Production: the founder-authorised one-off run', () => {
    const PROD = 'brfdqkondnnzsguailcc'
    const PKEY = 'p'.repeat(40)
    const eq = (a: string, b: string) => a !== '' && a === b
    const open = productionPosterBackfillFor('member-production', PROD, PKEY, [KEY, 'd'.repeat(40)], eq)
    const prodReq = (headers: Record<string, string>, body?: BodyInit) =>
      new Request('http://local/post-media/poster-backfill', { method: 'POST', headers, body })
    const prodDeps = (o: typeof open) => {
      const f = fakeDeps({ ok: true, data: [row(ID1)] }, { allowed: false })
      ;(f.deps as { productionPosterBackfill?: unknown }).productionPosterBackfill = o
      return f
    }
    const confirmed = { 'x-poster-backfill-confirm': `BACKFILL POSTERS ON ${PROD}`, 'x-production-poster-key': PKEY }

    it('opens only on member Production, with a key of 32 characters or more that equals no other key', () => {
      expect(open?.ref).toBe(PROD)
      expect(productionPosterPhrase(PROD)).toBe('BACKFILL POSTERS ON brfdqkondnnzsguailcc')
      expect(productionPosterBackfillFor('staging', 'kpudeppgokpjhvaqrprn', PKEY, [], eq)).toBeNull()
      expect(productionPosterBackfillFor('local', PROD, PKEY, [], eq)).toBeNull()
      expect(productionPosterBackfillFor(null, PROD, PKEY, [], eq)).toBeNull()
      expect(productionPosterBackfillFor('member-production', PROD, '', [], eq)).toBeNull()
      expect(productionPosterBackfillFor('member-production', PROD, 'short', [], eq)).toBeNull()
      // The sample media key or the drain key reused as the poster key: closed (it must be its own credential).
      expect(productionPosterBackfillFor('member-production', PROD, KEY, [KEY], eq)).toBeNull()
      expect(productionPosterBackfillFor('member-production', 'not a ref', PKEY, [], eq)).toBeNull()
    })

    it('without the founder\'s temporary key (the normal state) it refuses everything, as before, touching nothing', async () => {
      const { deps, calls, uploads } = prodDeps(null)
      for (const h of [confirmed, { ...confirmed, 'x-sample-media-key': KEY }, {}]) {
        expect((await handle(prodReq({ ...h, 'x-poster-step': 'list', 'x-poster-limit': '5' }), 'poster-backfill', deps)).status).toBe(404)
      }
      expect(calls).toEqual([])
      expect(uploads).toEqual([])
    })

    it('a Staging-style call (the sample media key only) is refused even while the run is open', async () => {
      const { deps, calls } = prodDeps(open)
      expect((await handle(req({ 'x-poster-step': 'list', 'x-poster-limit': '5' }), 'poster-backfill', deps)).status).toBe(404)
      expect((await handle(prodReq({ 'x-sample-media-key': KEY, 'x-poster-backfill-confirm': confirmed['x-poster-backfill-confirm'], 'x-poster-step': 'list', 'x-poster-limit': '5' }), 'poster-backfill', deps)).status).toBe(404)
      // The poster key in the sample header does nothing either.
      expect((await handle(prodReq({ 'x-sample-media-key': PKEY, 'x-poster-backfill-confirm': confirmed['x-poster-backfill-confirm'], 'x-poster-step': 'list', 'x-poster-limit': '5' }), 'poster-backfill', deps)).status).toBe(404)
      expect(calls).toEqual([])
    })

    it('a missing or wrong confirmation, or a wrong key, is refused before anything is read', async () => {
      const { deps, calls, uploads } = prodDeps(open)
      const tries: Array<Record<string, string>> = [
        { 'x-production-poster-key': PKEY },
        { ...confirmed, 'x-poster-backfill-confirm': 'BACKFILL POSTERS ON kpudeppgokpjhvaqrprn' },
        { ...confirmed, 'x-poster-backfill-confirm': 'backfill posters on brfdqkondnnzsguailcc' },
        { ...confirmed, 'x-production-poster-key': 'wrong' },
        { ...confirmed, 'x-production-poster-key': KEY },
      ]
      for (const h of tries) {
        expect((await handle(prodReq({ ...h, 'x-poster-step': 'list', 'x-poster-limit': '5' }), 'poster-backfill', deps)).status).toBe(404)
        expect((await handle(prodReq({ ...h, 'x-poster-step': 'store', 'x-upload-id': ID1 }, jpeg as unknown as BodyInit), 'poster-backfill', deps)).status).toBe(404)
      }
      expect(calls).toEqual([])
      expect(uploads).toEqual([])
    })

    it('with all three (open, the phrase, the key) it runs the same list and store steps, which never replace a poster', async () => {
      const { deps, calls, uploads, signed } = prodDeps(open)
      const listed = await handle(prodReq({ ...confirmed, 'x-poster-step': 'list', 'x-poster-limit': '5' }), 'poster-backfill', deps)
      expect(listed.status).toBe(200)
      expect(signed).toEqual([{ paths: [`${U}/${ID1}.mp4`], seconds: POSTER_BACKFILL_LINK_SECONDS, bucket: 'post-videos' }])
      const stored = await handle(prodReq({ ...confirmed, 'x-poster-step': 'store', 'x-upload-id': ID1 }, jpeg as unknown as BodyInit), 'poster-backfill', deps)
      expect(stored.status).toBe(200)
      expect(uploads.map((u) => u.path)).toEqual([`${U}/${ID1}-poster.jpg`])
      expect(calls.map((c) => c.fn)).toEqual(['svc_videos_without_poster', 'svc_videos_without_poster', 'svc_video_poster_stored'])
      // No other route opens with the poster key: a member route still needs a member.
      expect((await handle(prodReq({ ...confirmed }), 'sample', deps)).status).toBe(401)
    })
  })
})
