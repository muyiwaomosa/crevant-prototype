import { describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { handle, type Deps } from '../post-media/handler.ts'
import { settleUnreadBody, UNREAD_BODY_MAX_BYTES, UNREAD_BODY_MAX_MS } from './unread-body.ts'

/** A request whose body arrives in chunks, recording how much was taken from it and whether it was given up. */
function streamed(chunks: number[], o: { declared?: number; stall?: boolean; breaks?: boolean } = {}) {
  const seen = { pulled: 0, cancelled: false }
  let i = 0
  const body = new ReadableStream<Uint8Array>({
    pull(c) {
      if (i < chunks.length) {
        seen.pulled += chunks[i]
        c.enqueue(new Uint8Array(chunks[i++]))
      } else if (o.breaks) c.error(new Error('connection reset'))
      else if (o.stall) return new Promise(() => {})
      else c.close()
    },
    cancel() {
      seen.cancelled = true
      return new Promise(() => {}) // a cancel that never settles must not hold the answer
    },
  }, { highWaterMark: 0 })
  const headers: Record<string, string> = o.declared === undefined ? {} : { 'content-length': String(o.declared) }
  const req = new Request('https://example.test/post-media/cleanup', { method: 'POST', headers, body, duplex: 'half' } as RequestInit)
  return { req, seen }
}

describe('settleUnreadBody', () => {
  it('reads a small unread body to its end, whether or not its length is declared', async () => {
    const a = streamed([2], { declared: 2 })
    expect(await settleUnreadBody(a.req)).toBe('read')
    expect(a.seen).toEqual({ pulled: 2, cancelled: false })
    const b = streamed([100, 100, 100])
    expect(await settleUnreadBody(b.req)).toBe('read')
    expect(b.seen).toEqual({ pulled: 300, cancelled: false })
  })

  it('reads a body of exactly the limit, and takes nothing from one declared a byte over it', async () => {
    expect(await settleUnreadBody(streamed([UNREAD_BODY_MAX_BYTES], { declared: UNREAD_BODY_MAX_BYTES }).req)).toBe('read')
    const over = streamed([1_000_000], { declared: UNREAD_BODY_MAX_BYTES + 1 })
    expect(await settleUnreadBody(over.req)).toBe('left')
    expect(over.seen.pulled).toBe(0)
  })

  it('stops an endless body at the limit when its length is missing or false', async () => {
    for (const declared of [undefined, 2]) {
      const endless = streamed(Array.from({ length: 1000 }, () => 4096), { declared })
      expect(await settleUnreadBody(endless.req)).toBe('left')
      expect(endless.seen.pulled).toBe(UNREAD_BODY_MAX_BYTES + 4096)
      expect(endless.seen.cancelled).toBe(true)
    }
  })

  it('gives up on a caller who stops sending, after the time limit for the whole body', async () => {
    vi.useFakeTimers()
    try {
      const slow = streamed([1], { declared: 2, stall: true })
      let result: string | undefined
      void settleUnreadBody(slow.req).then((r) => { result = r })
      await vi.advanceTimersByTimeAsync(UNREAD_BODY_MAX_MS - 1)
      expect(result).toBeUndefined()
      await vi.advanceTimersByTimeAsync(1)
      expect(result).toBe('left')
      expect(vi.getTimerCount()).toBe(0)
    } finally {
      vi.useRealTimers()
    }
  })

  it('does nothing without a body or once the body was read, and never throws when the connection breaks', async () => {
    expect(await settleUnreadBody(new Request('https://example.test/x', { method: 'POST' }))).toBe('none')
    const used = new Request('https://example.test/x', { method: 'POST', body: '{}' })
    await used.text()
    expect(await settleUnreadBody(used)).toBe('none')
    const held = new Request('https://example.test/x', { method: 'POST', body: '{}' })
    held.body!.getReader()
    expect(await settleUnreadBody(held)).toBe('none')
    expect(await settleUnreadBody(streamed([1], { breaks: true }).req)).toBe('left')
  })
})

describe('post-media answers only after its checks, then settles the body', () => {
  it('still refuses without a session before anything is read from the body', async () => {
    const verifyUser = vi.fn(async () => false)
    const deps = { verifyUser, drainKeyMatches: () => false, sampleKeyMatches: () => false } as unknown as Deps
    for (const route of ['photo', 'links', 'cleanup', 'deletions', 'mod-photo', 'mod-drain', 'check', 'drain', 'ad-file']) {
      const { req, seen } = streamed([2], { declared: 2 })
      const res = await handle(req, route, deps)
      expect(res.status, route).toBe(401)
      expect(await res.json()).toEqual({ error: 'not_signed_in' })
      expect(seen.pulled, `${route}: read before refusing`).toBe(0)
      expect(await settleUnreadBody(req), route).toBe('read')
    }
    expect(verifyUser).not.toHaveBeenCalled()
  })

  it('sends every answer but the preflight through respond, which settles the body', () => {
    const index = readFileSync('supabase/functions/post-media/index.ts', 'utf8')
    const serve = index.slice(index.indexOf('Deno.serve('))
    expect(serve).toMatch(/const respond = async \(res: Response\) => \{\n {4}await settleUnreadBody\(req\)\n/)
    const returns = serve.split('\n').filter((l) => /^ {2,4}(if \(req\.method === 'OPTIONS'\) )?return /.test(l) && !/return res$/.test(l))
    expect(returns).toHaveLength(4)
    expect(returns.filter((l) => /return (await )?respond\(/.test(l))).toHaveLength(3)
    expect(returns.filter((l) => l.includes("req.method === 'OPTIONS'"))).toHaveLength(1)
  })
})
