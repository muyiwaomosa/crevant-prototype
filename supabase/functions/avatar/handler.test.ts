// Unit tests for profile covers in the avatar Edge Function (SP-UX-001 UX-19,
// 20261231500000): image validation (exact 1500 x 600, decode limits, a fresh
// encode of at most 300 KB with no metadata) and the cover routes, with every
// outside call faked.
import { describe, expect, it } from 'vitest'
import { encode } from './vendor/jpeg-js-0.4.4/encoder.js'
import { decode } from './vendor/jpeg-js-0.4.4/decoder.js'
import { handle, type Deps, type RpcResult } from './handler.ts'
import { AVATAR, checkHeader, COVER, COVER_MAX_STORED_BYTES, ImageRejected, reencode } from './image.ts'

const MEMBER = '00000000-0000-4000-8000-0000000000a1'
const PATH = `${MEMBER}/00000000-0000-4000-8000-0000000000c1.jpg`

/** A smooth test image (gradients compress well, as photos of skies and walls do). */
function jpeg(width: number, height: number, quality = 90): Uint8Array {
  const data = new Uint8Array(width * height * 4)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4
      data[i] = (x * 255) / width
      data[i + 1] = (y * 255) / height
      data[i + 2] = 128
      data[i + 3] = 255
    }
  }
  return new Uint8Array(encode({ data, width, height }, quality).data)
}

/** Inserts an APP1 Exif segment carrying GPS-like text right after the start-of-image marker. */
function withExif(bytes: Uint8Array): Uint8Array {
  const payload = new TextEncoder().encode('Exif\0\0GPSLatitude 43.6532 N; GPSLongitude 79.3832 W; Make SecretPhone')
  const length = payload.length + 2
  const seg = new Uint8Array(4 + payload.length)
  seg.set([0xff, 0xe1, length >> 8, length & 0xff])
  seg.set(payload, 4)
  const out = new Uint8Array(bytes.length + seg.length)
  out.set(bytes.subarray(0, 2))
  out.set(seg, 2)
  out.set(bytes.subarray(2), 2 + seg.length)
  return out
}

const contains = (hay: Uint8Array, needle: string) => new TextDecoder('latin1').decode(hay).includes(needle)

describe('cover images: exactly 1500 x 600, re-encoded to at most 300 KB, no metadata', () => {
  it('accepts an exact 1500 x 600 JPEG and stores only a fresh encode without EXIF or GPS', () => {
    const input = withExif(jpeg(1500, 600))
    expect(contains(input, 'GPSLatitude')).toBe(true)
    expect(checkHeader(input, COVER)).toEqual({ width: 1500, height: 600 })
    const out = reencode(input, COVER)
    expect(out.length).toBeLessThanOrEqual(COVER_MAX_STORED_BYTES)
    expect(COVER_MAX_STORED_BYTES).toBe(307200)
    expect(contains(out, 'Exif')).toBe(false)
    expect(contains(out, 'GPS')).toBe(false)
    expect(contains(out, 'SecretPhone')).toBe(false)
    // No APP1 (EXIF) or APP2 (ICC) segment survives.
    for (let i = 2; i + 1 < out.length && !(out[i] === 0xff && out[i + 1] === 0xda); ) {
      expect(out[i]).toBe(0xff)
      expect([0xe1, 0xe2]).not.toContain(out[i + 1])
      i += 2 + ((out[i + 2] << 8) | out[i + 3])
    }
    const back = decode(out, { useTArray: true })
    expect([back.width, back.height]).toEqual([1500, 600])
  })

  it('refuses any other size, a picture-sized file, a non-JPEG and an undecodable body', () => {
    const code = (f: () => unknown) => {
      try {
        f()
        return 'accepted'
      } catch (e) {
        return e instanceof ImageRejected ? e.code : 'other'
      }
    }
    expect(code(() => checkHeader(jpeg(1500, 601), COVER))).toBe('wrong_size')
    expect(code(() => checkHeader(jpeg(1200, 480), COVER))).toBe('wrong_size')
    expect(code(() => checkHeader(jpeg(512, 512), COVER))).toBe('wrong_size')
    expect(code(() => checkHeader(jpeg(1500, 600), AVATAR))).toBe('wrong_size')
    expect(code(() => checkHeader(new TextEncoder().encode('\x89PNG\r\n\x1a\n not a jpeg'), COVER))).toBe('not_jpeg')
    const good = jpeg(1500, 600)
    const truncated = good.slice(0, Math.floor(good.length / 3))
    expect(code(() => reencode(truncated, COVER))).not.toBe('accepted')
    expect(code(() => reencode(new Uint8Array(1_000_001), COVER))).toBe('too_large')
  })

  it('pictures are unchanged: exactly 512 x 512, at most 200 KB', () => {
    const out = reencode(withExif(jpeg(512, 512)))
    expect(out.length).toBeLessThanOrEqual(200 * 1024)
    expect(contains(out, 'GPS')).toBe(false)
  })
})

type Call = { fn: string; body: Record<string, unknown>; as: 'caller' | 'service' }

function fake(over: Partial<{ begin: RpcResult; commit: RpcResult; remove: RpcResult; covers: RpcResult; upload: boolean; sign: Record<string, string> | null; verified: boolean }> = {}) {
  const calls: Call[] = []
  const uploads: Array<{ path: string; bucket: string | undefined; bytes: number }> = []
  const removed: string[][] = []
  const signed: Array<{ paths: string[]; bucket: string | undefined }> = []
  const answer = (fn: string): RpcResult =>
    fn === 'app_cover_begin' ? (over.begin ?? { ok: true, data: PATH })
    : fn === 'svc_cover_commit' ? (over.commit ?? { ok: true, data: null })
    : fn === 'app_cover_remove' ? (over.remove ?? { ok: true, data: true })
    : fn === 'app_covers' ? (over.covers ?? { ok: true, data: [{ id: MEMBER, path: PATH, focal_x: 0.25, focal_y: 0.75, updated_at: '2026-12-01T10:00:00Z' }] })
    : { ok: true, data: null }
  const deps: Deps = {
    verifyUser: async () => over.verified ?? true,
    userRpc: async (_t, fn, body) => {
      calls.push({ fn, body, as: 'caller' })
      return answer(fn)
    },
    serviceRpc: async (fn, body) => {
      calls.push({ fn, body, as: 'service' })
      return answer(fn)
    },
    upload: async (path, bytes, bucket) => {
      uploads.push({ path, bucket, bytes: bytes.length })
      return over.upload ?? true
    },
    remove: async (paths) => {
      removed.push(paths)
      return true
    },
    sign: async (paths, _s, bucket) => {
      signed.push({ paths, bucket })
      return over.sign === undefined ? Object.fromEntries(paths.map((p) => [p, `/object/sign/profile-covers/${p}?token=t`])) : over.sign
    },
    log: () => undefined,
  }
  return { deps, calls, uploads, removed, signed }
}

const post = (action: string, body: BodyInit, token = 'a.b.c') =>
  new Request(`http://local/avatar/${action}`, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body })

describe('cover-upload: the database authorises, decides the path and commits; only clean bytes are stored', () => {
  it('stores the re-encoded file at the database path in the covers bucket, then commits it; deletes nothing', async () => {
    const f = fake()
    const r = await handle(post('cover-upload', withExif(jpeg(1500, 600)) as unknown as BodyInit), 'cover-upload', f.deps)
    expect(r.status).toBe(200)
    expect(f.calls.map((c) => `${c.as}:${c.fn}`)).toEqual(['caller:app_cover_begin', 'service:svc_cover_commit'])
    expect(f.calls[1].body).toEqual({ p_path: PATH })
    expect(f.uploads).toEqual([{ path: PATH, bucket: 'profile-covers', bytes: expect.any(Number) }])
    expect(f.uploads[0].bytes).toBeLessThanOrEqual(307200)
    expect(f.removed).toEqual([])
  })

  it('refuses a wrong size or a non-JPEG before asking the database (no limit used)', async () => {
    for (const body of [jpeg(1500, 500), jpeg(512, 512), new TextEncoder().encode('hello')]) {
      const f = fake()
      const r = await handle(post('cover-upload', body as unknown as BodyInit), 'cover-upload', f.deps)
      expect(r.status).toBe(422)
      expect(f.calls).toEqual([])
      expect(f.uploads).toEqual([])
    }
  })

  it('refuses a body over 1 MB, and an unsigned caller, before anything else', async () => {
    const big = fake()
    expect((await handle(post('cover-upload', new Uint8Array(1_000_001) as unknown as BodyInit), 'cover-upload', big.deps)).status).toBe(413)
    expect(big.calls).toEqual([])
    const out = fake({ verified: false })
    expect((await handle(post('cover-upload', jpeg(1500, 600) as unknown as BodyInit), 'cover-upload', out.deps)).status).toBe(401)
    expect((await handle(post('cover-upload', jpeg(1500, 600) as unknown as BodyInit, 'not-a-jwt'), 'cover-upload', fake().deps)).status).toBe(401)
    expect(out.calls).toEqual([])
  })

  it('switch off or limit reached: the database refuses and nothing is stored', async () => {
    const off = fake({ begin: { ok: false, status: 400, code: 'covers_unavailable' } })
    const r = await handle(post('cover-upload', jpeg(1500, 600) as unknown as BodyInit), 'cover-upload', off.deps)
    expect(r.status).toBe(403)
    expect(await r.json()).toEqual({ error: 'covers_unavailable' })
    expect(off.uploads).toEqual([])
    const limit = fake({ begin: { ok: false, status: 400, code: 'rate_limited' } })
    expect((await handle(post('cover-upload', jpeg(1500, 600) as unknown as BodyInit), 'cover-upload', limit.deps)).status).toBe(429)
  })

  it('never uses a path the database did not hand out', async () => {
    const f = fake({ begin: { ok: true, data: '../../avatars/someone.jpg' } })
    expect((await handle(post('cover-upload', jpeg(1500, 600) as unknown as BodyInit), 'cover-upload', f.deps)).status).toBe(502)
    expect(f.uploads).toEqual([])
  })

  it('a refused commit (switch turned off, access revoked) queues the stored file through the database', async () => {
    const f = fake({ commit: { ok: false, status: 400, code: 'covers_unavailable' } })
    const r = await handle(post('cover-upload', jpeg(1500, 600) as unknown as BodyInit), 'cover-upload', f.deps)
    expect(r.status).toBe(403)
    expect(f.calls.map((c) => c.fn)).toEqual(['app_cover_begin', 'svc_cover_commit', 'svc_cover_orphan'])
    expect(f.calls[2].body).toEqual({ p_path: PATH, p_reason: 'commit refused' })
    expect(f.removed).toEqual([])
  })

  it('a failed store queues the path and commits nothing', async () => {
    const f = fake({ upload: false })
    expect((await handle(post('cover-upload', jpeg(1500, 600) as unknown as BodyInit), 'cover-upload', f.deps)).status).toBe(502)
    expect(f.calls.map((c) => c.fn)).toEqual(['app_cover_begin', 'svc_cover_orphan'])
  })
})

describe('cover-remove and cover-links', () => {
  it('removal asks the database as the caller and deletes no file itself', async () => {
    const f = fake()
    const r = await handle(post('cover-remove', '{}'), 'cover-remove', f.deps)
    expect(r.status).toBe(200)
    expect(await r.json()).toEqual({ ok: true, removed: true })
    expect(f.calls).toEqual([{ fn: 'app_cover_remove', body: {}, as: 'caller' }])
    expect(f.removed).toEqual([])
  })

  it('links: only what the database returns, signed in the covers bucket, with the focal point', async () => {
    const f = fake()
    const r = await handle(post('cover-links', JSON.stringify({ ids: [MEMBER, MEMBER] })), 'cover-links', f.deps)
    expect(r.status).toBe(200)
    expect(f.calls).toEqual([{ fn: 'app_covers', body: { p_members: [MEMBER] }, as: 'caller' }])
    expect(f.signed).toEqual([{ paths: [PATH], bucket: 'profile-covers' }])
    expect(await r.json()).toEqual({
      covers: { [MEMBER]: { url: `/object/sign/profile-covers/${PATH}?token=t`, focalX: 0.25, focalY: 0.75, updatedAt: '2026-12-01T10:00:00Z' } },
      expiresIn: 3600,
    })
  })

  it('links: switch off (the database returns nothing) signs nothing; bad ids are refused', async () => {
    const off = fake({ covers: { ok: true, data: [] } })
    const r = await handle(post('cover-links', JSON.stringify({ ids: [MEMBER] })), 'cover-links', off.deps)
    expect(await r.json()).toEqual({ covers: {} })
    expect(off.signed).toEqual([])
    for (const ids of [['not-a-uuid'], 'x', Array.from({ length: 101 }, () => MEMBER)]) {
      expect((await handle(post('cover-links', JSON.stringify({ ids })), 'cover-links', fake().deps)).status).toBe(400)
    }
  })

  it('links: a malformed path or focal point from the database is never passed on', async () => {
    const f = fake({ covers: { ok: true, data: [{ id: MEMBER, path: 'avatars/../x.jpg', focal_x: 0.5, focal_y: 0.5 }] } })
    expect(await (await handle(post('cover-links', JSON.stringify({ ids: [MEMBER] })), 'cover-links', f.deps)).json()).toEqual({ covers: {} })
    const g = fake({ covers: { ok: true, data: [{ id: MEMBER, path: PATH, focal_x: 7, focal_y: 'x', updated_at: null }] } })
    const body = await (await handle(post('cover-links', JSON.stringify({ ids: [MEMBER] })), 'cover-links', g.deps)).json()
    expect(body.covers[MEMBER]).toMatchObject({ focalX: 0.5, focalY: 0.5, updatedAt: null })
  })
})
