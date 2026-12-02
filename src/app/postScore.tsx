import { useEffect, useState } from 'react'
import clsx from 'clsx'
import { Link } from 'react-router-dom'
import { cardClass } from '../components/ui'
import type { Post, PostConnectionScoreDetail, PostConnectionScoreType } from './api'
import { useAppApi } from './AppApiContext'

/**
 * Post Connection Score (UX-45, migration 20261231910000): the meaningful
 * engagement a post has generated. Not points, not money, not a ranking
 * signal, and distinct from the member's own Connection Score (no CP unit, its
 * own glyph). The server decides everything: nothing is shown while the
 * post_connection_scores switch is off (the default), and when it is on a
 * figure only at 5 or more contributors (the author's own post at 5 viewers).
 * The client shows a figure only where one comes back: never a 0, never a
 * placeholder, never an optimistic change.
 */

type ScoreStore = {
  available: boolean | undefined
  scores: Map<string, { n: number | null; at: number }>
  request(id: string): void
  subscribe(fn: () => void): () => void
}
const SCORE_TTL_MS = 120_000
const stores = new WeakMap<object, ScoreStore>()

/** One batch read per 25 ms for every card on screen (up to 100 posts a call), kept two minutes. */
function scoreStore(api: ReturnType<typeof useAppApi>): ScoreStore {
  const known = stores.get(api)
  if (known) return known
  const queue = new Set<string>()
  const listeners = new Set<() => void>()
  let timer: ReturnType<typeof setTimeout> | null = null
  const store: ScoreStore = {
    available: undefined,
    scores: new Map(),
    request(id) {
      const have = store.scores.get(id)
      if (store.available === false || queue.has(id) || (have && Date.now() - have.at < SCORE_TTL_MS)) return
      queue.add(id)
      timer ??= setTimeout(flush, 25)
    },
    subscribe(fn) {
      listeners.add(fn)
      return () => void listeners.delete(fn)
    },
  }
  async function flush() {
    timer = null
    const ids = [...queue]
    queue.clear()
    try {
      const got = await api.postConnectionScores(ids)
      if (got === null) store.available = false
      else {
        store.available = true
        const at = Date.now()
        for (const id of ids) store.scores.set(id, { n: got[id] ?? null, at })
      }
    } catch {
      // An extra: the card shows without it.
    }
    for (const fn of listeners) fn()
  }
  stores.set(api, store)
  return store
}

/** The post's score: a number where the server sent one, otherwise null (or undefined while loading). */
export function usePostScore(postId: string): number | null | undefined {
  const api = useAppApi()
  const store = scoreStore(api)
  const [, bump] = useState(0)
  useEffect(() => store.subscribe(() => bump((v) => v + 1)), [store])
  useEffect(() => store.request(postId), [store, postId])
  return store.scores.get(postId)?.n
}

/** The post score glyph: the Splitpost symbol's two bars, without the ring of the member's score. */
export function PostScoreGlyph({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true" focusable="false">
      <path className="fill-brand-700" d="M3 11.5V6.6A2.1 2.1 0 0 1 5.1 4.5H18.9A2.1 2.1 0 0 1 21 6.6V8Z" />
      <path className="fill-brand-300" d="M3 15.5L21 11.5V17.4A2.1 2.1 0 0 1 18.9 19.5H5.1A2.1 2.1 0 0 1 3 17.4Z" />
    </svg>
  )
}

export const postScoreLabel = (n: number) => `Post Connection Score ${n.toLocaleString('en-US')}`

/**
 * The compact chip under the post's text, in the card's meta area (never in
 * the action row). The original card and every repost card carry the original
 * post's id, so they show the same figure. On your own post it opens Post
 * Insights; on anyone else's it is a plain label.
 */
export function PostScoreChip({ post }: { post: Post }) {
  const n = usePostScore(post.id)
  if (typeof n !== 'number' || n <= 0) return null
  const body = (
    <>
      <PostScoreGlyph className="size-4 shrink-0" />
      <span aria-hidden="true">
        Post score <span className="font-bold tabular-nums">{n.toLocaleString('en-US')}</span>
      </span>
      <span className="sr-only">{postScoreLabel(n)}</span>
    </>
  )
  const chip = 'mt-2.5 inline-flex min-h-8 items-center gap-1.5 rounded-full border border-sp-secondary bg-card px-3 text-meta font-semibold text-sp-secondary-text'
  return (
    <div data-testid="post-score">
      {post.isMine ? (
        <Link to={`/app/post/${post.id}/insights`} className={clsx(chip, 'hover:bg-sp-secondary-tint')} title="Post insights" data-testid="post-score-chip">
          {body}
        </Link>
      ) : (
        <span className={chip} title={postScoreLabel(n)} data-testid="post-score-chip">
          {body}
        </span>
      )}
    </div>
  )
}

const TYPE_LABEL: Record<PostConnectionScoreType, string> = {
  meaningful_comment: 'Meaningful comments',
  save: 'Saves',
  repost: 'Reposts',
  verified_share: 'Verified shares',
  video_watch: 'Qualified video watches',
}
const TYPE_ORDER: PostConnectionScoreType[] = ['meaningful_comment', 'save', 'repost', 'verified_share', 'video_watch']

/** The Post Insights section, for the author. Shown only where the server returns it (switch on). */
export function PostScoreSection({ post }: { post: Post }) {
  const api = useAppApi()
  const [d, setD] = useState<PostConnectionScoreDetail | null>(null)
  useEffect(() => {
    let live = true
    setD(null)
    api.postConnectionScoreDetail(post.id).then(
      (x) => live && setD(x),
      () => live && setD(null),
    )
    return () => {
      live = false
    }
  }, [api, post.id])
  if (!d) return null
  const isVideo = post.media?.kind === 'video'
  return (
    <section className={clsx(cardClass, 'grid gap-3 p-4')} aria-labelledby="post-score-heading" data-testid="post-score-section">
      <h2 id="post-score-heading" className="font-display text-title font-extrabold text-ink-900">
        Post Connection Score
      </h2>
      {d.suppressed || d.score === null ? (
        <p className="m-0 text-body text-ink-700" data-testid="post-score-suppressed">
          Shown once at least {d.threshold} people have seen this post.
        </p>
      ) : (
        <>
          <div className="flex items-center gap-3">
            <span className="grid size-12 place-items-center rounded-media border border-sp-secondary bg-card">
              <PostScoreGlyph className="size-7" />
            </span>
            <span className="font-display text-hero font-extrabold leading-none tabular-nums text-ink-900" data-testid="post-score-total">
              {d.score.toLocaleString('en-US')}
            </span>
          </div>
          <p className="m-0 text-body text-ink-700">Meaningful engagement this post has generated. It isn't points or money.</p>
          <dl className="m-0 grid divide-y divide-hairline border-y border-hairline" data-testid="post-score-breakdown">
            {TYPE_ORDER.map((t) => {
              const row = d.breakdown.find((r) => r.type === t)
              const notVideo = t === 'video_watch' && !isVideo
              return (
                <div key={t} className="flex items-center gap-3 py-2.5" data-testid={`post-score-${t}`}>
                  <dt className="min-w-0 flex-1 text-body text-ink-800">{TYPE_LABEL[t]}</dt>
                  <dd className="m-0 text-body tabular-nums text-ink-600">{notVideo ? 'Not a video' : (row?.count ?? 0)}</dd>
                  <dd className="m-0 w-12 text-right text-body font-bold tabular-nums text-ink-900">
                    {notVideo ? <span aria-label="none">—</span> : (row?.points ?? 0)}
                  </dd>
                </div>
              )
            })}
            <div className="flex items-center gap-3 py-2.5" data-testid="post-score-contributors">
              <dt className="min-w-0 flex-1 text-body text-ink-800">Unique meaningful contributors</dt>
              <dd className="m-0 text-body font-bold tabular-nums text-ink-900">{d.contributors ?? 0}</dd>
            </div>
          </dl>
          <p className="m-0 text-meta text-ink-600">
            Each person counts once for each kind of contribution, and never you. Likes and views don't change it. Your own Connection Score is separate.
          </p>
        </>
      )}
    </section>
  )
}
