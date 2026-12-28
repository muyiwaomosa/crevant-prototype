import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'
import { Link } from 'react-router-dom'
import { Check } from 'lucide-react'
import { Skeleton } from '../components/ui'
import { LIMITS, type Comment, type Post } from './api'
import { useAppApi } from './AppApiContext'
import { useRecognize, type Confirmed } from './recognition'
import { ErrorNote, MemberAvatarLink, MemberLink, TextComposer, When } from './components'
import { commentText } from './commentPhotos'

/**
 * Inline commenting (SP-UX-001 UX-07). The comment control on a card opens
 * the latest comments and a composer under that card, one card at a time,
 * without leaving Home or Discover. There is no character counter and no
 * points hint: the meaningful-comment rule, duplicate checks, moderation and
 * limits stay on the server. A small "+3 Connection Points" appears under the
 * new comment only after the server confirms the award.
 */

// Which card has its comments open: one at a time, across the page.
let openId: string | null = null
const listeners = new Set<() => void>()
function setOpenId(id: string | null) {
  openId = id
  for (const l of listeners) l()
}
const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => listeners.delete(l)
}

/** Whether this card's comments are open, and a toggle that closes any other card's. */
export function useInlineComments(postId: string): [boolean, () => void, () => void] {
  const current = useSyncExternalStore(subscribe, () => openId, () => null)
  const toggle = useCallback(() => setOpenId(openId === postId ? null : postId), [postId])
  const close = useCallback(() => {
    if (openId === postId) setOpenId(null)
  }, [postId])
  // A card that leaves the page doesn't keep the slot.
  useEffect(() => close, [close])
  return [current === postId, toggle, close]
}

/** How many of the latest comments show under the card; "View all" opens the post. */
export const INLINE_LATEST = 3

export function InlineComments({ post, id, onCount }: { post: Post; id: string; onCount: (n: number) => void }) {
  const api = useAppApi()
  const recognize = useRecognize()
  const [comments, setComments] = useState<Comment[] | undefined>(undefined)
  const [total, setTotal] = useState(post.commentCount)
  const [error, setError] = useState<unknown>(null)
  // The confirmed award for a comment just posted, by comment id (server confirmation only).
  const [confirmed, setConfirmed] = useState<Record<string, Confirmed>>({})
  const load = useCallback(async () => {
    try {
      const all = await api.comments(post.id)
      setComments(all)
      setTotal(all.length)
      onCount(all.length)
      setError(null)
    } catch (e) {
      setError(e)
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, post.id])
  useEffect(() => {
    void load()
  }, [load])

  const first = post.author.displayName.split(/\s+/)[0] || post.author.displayName
  const latest = (comments ?? []).slice(-INLINE_LATEST)
  const more = total - latest.length

  return (
    // The preview's .inline-comments: a hairline above, then the comments and the composer, 10px apart.
    <div id={id} className="mt-1.5 grid gap-2.5 border-t border-hairline pb-2 pt-2.5" data-testid="inline-comments">
      {comments === undefined && error === null && (
        <div role="status" aria-label="Loading comments" className="grid gap-2.5">
          {Array.from({ length: Math.min(Math.max(post.commentCount, 1), INLINE_LATEST) }, (_, i) => (
            <div key={i} className="flex gap-2.5">
              <Skeleton round height={30} />
              <div className="flex-1 space-y-1.5 pt-0.5">
                <Skeleton height={10} width="35%" />
                <Skeleton height={12} width="85%" />
              </div>
            </div>
          ))}
        </div>
      )}
      {error !== null && comments === undefined && (
        <ErrorNote error={error} />
      )}
      {latest.length > 0 && (
        <ul className="grid gap-2.5" aria-label="Latest comments">
          {latest.map((c) => (
            <li key={c.id} className="grid grid-cols-[auto_minmax(0,1fr)] gap-2.5 text-sm" data-testid="inline-comment">
              <MemberAvatarLink member={c.author} size={30} />
              <div className="min-w-0">
                <p className="truncate text-caption text-sp-muted">
                  {c.isMine ? <b className="text-sp-ink">You</b> : <MemberLink member={c.author} className="text-caption font-bold text-sp-ink" />} · <When iso={c.createdAt} />
                </p>
                <p className="m-0 whitespace-pre-wrap break-words text-sp-ink">{commentText(c.body)}</p>
                {confirmed[c.id] && (
                  <p className="mt-0.5 inline-flex items-center gap-1 text-caption font-bold text-success motion-safe:animate-fade" data-testid="comment-confirmed">
                    <Check className="size-3.5" strokeWidth={2.5} aria-hidden="true" />
                    {confirmed[c.id].title}
                  </p>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      {more > 0 && (
        <Link to={`/app/post/${post.id}`} className="-my-1.5 inline-flex min-h-10 items-center justify-self-start text-meta font-semibold text-brand-600 hover:underline" data-testid="inline-view-all">
          View all {total} comments
        </Link>
      )}
      <TextComposer
        label={post.isMine ? 'Add a comment' : `Reply to ${post.author.displayName}`}
        placeholder={post.isMine ? 'Add a comment…' : `Reply to ${first}…`}
        max={LIMITS.comment}
        submitLabel="Post"
        rows={2}
        counter={false}
        variant="inline"
        autoFocus
        onSubmit={async (text, requestId) => {
          const commentId = await api.addComment(post.id, text, requestId)
          await load()
          // Only what the server confirms is said, beside the comment it is for.
          void recognize({ postId: post.id, action: 'meaningful_comment' }, { silent: true, speak: true }).then((c) => {
            if (c && c.points > 0) setConfirmed((m) => ({ ...m, [commentId]: c }))
          })
        }}
      />
    </div>
  )
}
