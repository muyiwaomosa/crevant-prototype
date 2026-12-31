// post-media/ad-file: the founder's upload of a test ad's picture or video (20270204000000). The database says who is the founder,
// the name is made here, and nothing but a token for that one new file is given out.
import { describe, expect, it } from 'vitest'
import { handle, type Deps, type RpcResult } from './handler.ts'

function fake(founder: RpcResult, verified = true, token: string | null = 'tok') {
  const paths: string[] = []
  const deps = {
    log: () => undefined,
    verifyUser: async () => verified,
    userRpc: async (_t: string, fn: string) => (fn === 'app_is_founder' ? founder : { ok: false, status: 400, code: 'x' }),
    signAdUpload: async (p: string) => {
      paths.push(p)
      return token
    },
  } as unknown as Deps
  return { deps, paths }
}
const post = (body: unknown) => new Request('http://local/post-media/ad-file', { method: 'POST', headers: { Authorization: 'Bearer aaa.bbb.ccc', 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
const yes: RpcResult = { ok: true, data: true }

describe('ad-file', () => {
  it('gives the founder a token for one new file, named here, whatever the browser asks for', async () => {
    const f = fake(yes)
    const r = await handle(post({ type: 'video/mp4', path: 'pesa/family.mp4' }), 'ad-file', f.deps)
    expect(r.status).toBe(200)
    expect(f.paths[0]).toMatch(/^uploads\/[0-9a-f-]{36}\.mp4$/)
    expect(await r.json()).toEqual({ path: f.paths[0], token: 'tok' })
  })
  it('refuses everyone else before anything is signed', async () => {
    for (const [f, status] of [[fake({ ok: true, data: false }), 403], [fake({ ok: false, status: 403, code: 'no_pilot_access' }), 403], [fake(yes, false), 401]] as const) {
      expect((await handle(post({ type: 'image/webp' }), 'ad-file', f.deps)).status).toBe(status)
      expect(f.paths).toEqual([])
    }
  })
  it('takes only the kinds the bucket takes, and says when storage fails', async () => {
    for (const type of ['image/svg+xml', 'text/html', 'constructor', 1, undefined]) {
      const f = fake(yes)
      expect((await handle(post({ type }), 'ad-file', f.deps)).status).toBe(400)
      expect(f.paths).toEqual([])
    }
    expect((await handle(post({ type: 'image/png' }), 'ad-file', fake(yes, true, null).deps)).status).toBe(502)
  })
})
