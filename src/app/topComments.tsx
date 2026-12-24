import { useEffect, useRef, useState } from 'react'
import type { AppApi, Comment, Conversation, MemberSummary } from './api'
import { useAppApi } from './AppApiContext'
import { MemberLink } from './components'

/**
 * Top comments under a post in a feed (founder request, Dec 24): up to two of the post's comments under the card, and
 * "View all N comments", which opens the existing comments view (the slide-up conversation, or the inline comments).
 * Read only, from the reads the comments view already uses: app_conversation where it exists (first comments only,
 * the creator's pinned comment first, then the most replied to, then the newest), otherwise app_comments (the newest).
 * Comments carry no reaction count today, so "most reactions" is not part of the order. A comment the creator has hidden
 * is never shown here. Nothing is read until the card is near the screen, and each post is read once per comment count.
 */

export const TOP_COMMENTS = 2

export type TopComment = { id: string; author: MemberSummary; body: string; pinned: boolean }

/** The comments to show, in order (pure, tested on its own). */
export function pickTopComments(source: { conversation: Conversation } | { comments: Comment[] }, limit = TOP_COMMENTS): TopComment[] {
  if ('conversation' in source) {
    const c = source.conversation
    const replies = new Map<string, number>()
    for (const x of c.comments) if (x.rootId && !x.hidden) replies.set(x.rootId, (replies.get(x.rootId) ?? 0) + 1)
    return c.comments
      .filter((x) => x.parentId === null && !x.hidden && x.body.trim() !== '')
      .map((x) => ({ x, pinned: x.id === c.pinnedId, replies: replies.get(x.id) ?? 0, at: Date.parse(x.createdAt) || 0 }))
      .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.replies - a.replies || b.at - a.at)
      .slice(0, limit)
      .map(({ x, pinned }) => ({ id: x.id, author: x.author, body: x.body, pinned }))
  }
  return source.comments
    .filter((x) => x.body.trim() !== '')
    .map((x) => ({ x, at: Date.parse(x.createdAt) || 0 }))
    .sort((a, b) => b.at - a.at)
    .slice(0, limit)
    .map(({ x }) => ({ id: x.id, author: x.author, body: x.body, pinned: false }))
}

// One read per post and comment count, shared by every card showing that post, kept with the data layer it came from
// (a new session, another account, has its own).
const caches = new WeakMap<AppApi, Map<string, Promise<TopComment[]>>>()
function readTopComments(api: AppApi, postId: string, count: number): Promise<TopComment[]> {
  const key = `${postId}:${count}`
  let cache = caches.get(api)
  if (!cache) caches.set(api, (cache = new Map()))
  const c = cache
  let p = c.get(key)
  if (!p) {
    p = (async () => {
      const conversation = api.conversation ? await api.conversation(postId) : null
      if (conversation) return pickTopComments({ conversation })
      return pickTopComments({ comments: await api.comments(postId) })
    })()
    p.catch(() => c.delete(key))
    c.set(key, p)
  }
  return p
}

export function TopComments({
  postId,
  count,
  onViewAll,
  opensSheet,
  quiet = false,
}: {
  postId: string
  count: number
  onViewAll: () => void
  opensSheet: boolean
  /** Premium redesign (design_v3): one quiet line per comment (cut short with an ellipsis), and a quieter "View all". */
  quiet?: boolean
}) {
  const api = useAppApi()
  const box = useRef<HTMLDivElement>(null)
  const [near, setNear] = useState(() => typeof IntersectionObserver === 'undefined')
  const [top, setTop] = useState<TopComment[] | null>(null)
  useEffect(() => {
    if (near || !box.current) return
    const io = new IntersectionObserver((es) => {
      if (es.some((e) => e.isIntersecting)) setNear(true)
    }, { rootMargin: '400px' })
    io.observe(box.current)
    return () => io.disconnect()
  }, [near])
  useEffect(() => {
    if (!near || count <= 0) return
    let live = true
    readTopComments(api, postId, count).then(
      (t) => live && setTop(t),
      () => live && setTop([]),
    )
    return () => {
      live = false
    }
  }, [api, postId, count, near])
  if (count <= 0) return null
  const shown = top ?? []
  return (
    <div ref={box} className={quiet ? 'sp3-comments px-1' : 'mt-1 grid gap-1'} data-testid="top-comments" data-design={quiet ? 'v3' : undefined}>
      {shown.length > 0 && (
        <ul className={quiet ? 'grid' : 'grid gap-1'} aria-label="Top comments">
          {shown.map((c) => (
            <li
              key={c.id}
              className={quiet ? 'sp3-comment min-w-0' : 'line-clamp-2 min-w-0 break-words text-body leading-snug text-text-primary'}
              data-testid="top-comment"
              data-pinned={c.pinned ? '' : undefined}
            >
              <MemberLink member={c.author} className={quiet ? undefined : 'font-bold text-text-primary [overflow-wrap:anywhere]'} />{' '}
              <span className={quiet ? undefined : 'whitespace-pre-line'}>{c.body}</span>
            </li>
          ))}
        </ul>
      )}
      <button
        type="button"
        onClick={onViewAll}
        aria-haspopup={opensSheet ? 'dialog' : undefined}
        className={
          quiet
            ? 'sp3-comments-all -ml-1 px-1'
            : '-ml-1 inline-flex min-h-11 items-center justify-self-start rounded-md px-1 text-meta font-semibold text-text-secondary hover:text-text-primary hover:underline focus-visible:outline-[2.5px] focus-visible:outline-offset-0 focus-visible:outline-accent-edge'
        }
        data-testid="top-comments-view-all"
      >
        {count === 1 ? 'View 1 comment' : `View all ${count} comments`}
      </button>
    </div>
  )
}
