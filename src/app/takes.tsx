import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { PageHeader, buttonClass } from '../components/ui'
import type { Post } from './api'
import { useAppApi } from './AppApiContext'
import { ErrorNote, PostItem, useLoad } from './components'

/** SP-PRODUCT-003 v3.1 Package C: reaction discovery. */
export function TakesPage() {
  const api = useAppApi()
  const { id = '' } = useParams()
  const [extra, setExtra] = useState<Post[]>([])
  const [more, setMore] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const first = useLoad(async () => (await api.postTakes?.(id)) ?? null, [api, id])
  if (first.loading && first.data === undefined) return <p className="text-meta text-sp-muted">Loading reactions…</p>
  if (first.error !== null) return <ErrorNote error={first.error} />
  const list = [...(first.data ?? []), ...extra]
  async function loadMore() {
    const last = list[list.length - 1]
    if (!last || busy) return
    setBusy(true)
    setError(null)
    try {
      const next = (await api.postTakes?.(id, { at: last.createdAt, id: last.id })) ?? []
      setExtra((x) => [...x, ...next])
      setMore(next.length === 20)
    } catch (e) {
      setError(e)
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <PageHeader title="Reactions" subtitle="What members added when they shared this post." />
      <p className="mb-3 text-meta">
        <Link to={`/app/post/${encodeURIComponent(id)}`} className="font-semibold text-brand-700 hover:underline">
          Open the original post
        </Link>
      </p>
      {list.length === 0 ? (
        <p className="text-body text-sp-muted" data-testid="takes-empty">
          No reactions yet.
        </p>
      ) : (
        <div className="grid gap-3" data-testid="takes-list">
          {list.map((p) => (
            <PostItem key={p.id} post={p} />
          ))}
        </div>
      )}
      {list.length > 0 && more && (first.data?.length ?? 0) === 20 && (
        <button type="button" onClick={() => void loadMore()} disabled={busy} className={`${buttonClass('secondary', 'sm')} mt-3`}>
          {busy ? 'Loading…' : 'Show more reactions'}
        </button>
      )}
      {error !== null && <ErrorNote error={error} />}
    </>
  )
}

