// Unit tests for the deletion queue drain's buckets (20261231500000): profile
// covers are deleted from their own bucket, and a row naming an unknown bucket
// is never deleted from post-photos (or anywhere): it is recorded as failed.
import { describe, expect, it } from 'vitest'
import { drain, DRAIN_BUCKETS, type Deps, type RpcResult } from './handler.ts'

const M = '00000000-0000-4000-8000-0000000000a1'
const F = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`

function fake(rows: Array<{ id: number; bucket: string; path: string }>, removeOk = true) {
  const removed: Array<{ bucket: string | undefined; paths: string[] }> = []
  const done: Array<Record<string, unknown>> = []
  const deps = {
    serviceRpc: async (fn: string, body: Record<string, unknown>): Promise<RpcResult> => {
      if (fn === 'svc_media_drain_claim') return { ok: true, data: rows }
      if (fn === 'svc_media_drain_done') done.push(body)
      if (fn === 'svc_deletion_register_unreported') return { ok: true, data: [] }
      return { ok: true, data: null }
    },
    remove: async (paths: string[], bucket?: string) => {
      removed.push({ bucket, paths })
      return removeOk
    },
    log: () => undefined,
  } as unknown as Deps
  return { deps, removed, done }
}

describe('the drain deletes each file from its own bucket only', () => {
  it('knows exactly three buckets', () => {
    expect(DRAIN_BUCKETS).toEqual(['post-photos', 'post-videos', 'profile-covers'])
  })

  it('profile covers are deleted from profile-covers, photos and videos from theirs', async () => {
    const f = fake([
      { id: 1, bucket: 'post-photos', path: `${M}/${F(1)}-feed.jpg` },
      { id: 2, bucket: 'post-videos', path: `${M}/${F(2)}.mp4` },
      { id: 3, bucket: 'profile-covers', path: `${M}/${F(3)}.jpg` },
    ])
    const r = await drain(f.deps, 'scheduled', 100)
    expect(r).toEqual({ ok: true, deleted: 3, failed: 0 })
    expect(f.removed).toEqual([
      { bucket: 'post-photos', paths: [`${M}/${F(1)}-feed.jpg`] },
      { bucket: 'post-videos', paths: [`${M}/${F(2)}.mp4`] },
      { bucket: 'profile-covers', paths: [`${M}/${F(3)}.jpg`] },
    ])
    expect(f.done[0]).toMatchObject({ p_deleted: [1, 2, 3], p_failed: [] })
  })

  it('an unknown bucket, or a path of the wrong shape for its bucket, is never deleted and is recorded as failed', async () => {
    const f = fake([
      { id: 4, bucket: 'avatars', path: `${M}/${F(4)}.jpg` },
      { id: 5, bucket: 'something-new', path: `${M}/${F(5)}.jpg` },
      { id: 6, bucket: 'profile-covers', path: `${M}/${F(6)}-feed.jpg` },
      { id: 7, bucket: 'profile-covers', path: `../${F(7)}.jpg` },
    ])
    const r = await drain(f.deps, 'scheduled', 100)
    expect(r).toEqual({ ok: true, deleted: 0, failed: 4 })
    expect(f.removed).toEqual([])
    expect(f.done[0]).toMatchObject({ p_deleted: [], p_failed: [4, 5, 6, 7] })
  })

  it('a storage failure keeps cover rows in the queue (failed, retried later)', async () => {
    const f = fake([{ id: 8, bucket: 'profile-covers', path: `${M}/${F(8)}.jpg` }], false)
    expect(await drain(f.deps, 'scheduled', 100)).toEqual({ ok: true, deleted: 0, failed: 1 })
    expect(f.done[0]).toMatchObject({ p_deleted: [], p_failed: [8] })
  })
})
