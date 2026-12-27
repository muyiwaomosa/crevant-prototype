import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import clsx from 'clsx'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { BellOff, BellRing, Flag, Link2, MessageSquareQuote, MoreHorizontal, Pin, PinOff, Reply, Trash2, EyeOff, Eye } from 'lucide-react'
import { Card, Sheet, useToast } from '../components/ui'
import { Message } from '../public/auth/AuthUi'
import { LIMITS, type Conversation, type ConversationComment, type ConversationState, type PhotoLinks, type Post, type TakeComment } from './api'
import { useAppApi } from './AppApiContext'
import { useFeaturesState } from './onboarding'
import { ErrorNote, MemberAvatarLink, MemberLink, MemberUsername, TextComposer, When, profilePath, useLoad } from './components'
import { ReportButton, ReportDialog, useModeration } from './moderation'
import { useDesignV2On } from './designV2'
import { ConfirmSheet } from './confirm'
import { useRecognize } from './recognition'
import { takePath, usePostReaction, useReactionsOn } from './reactions'
import { CommentPhoto, CommentPhotoViewer, PhotoTrayError, commentText, useCommentPhotoDraft, useCommentPhotosOn } from './commentPhotos'

/**
 * SP-PRODUCT-003 v3.1 Package D: enhanced conversations. While the conversations switch is on (and the server has
 * Package D), a post's comments become threads: direct replies, follow and mute, unread replies, a pinned comment, the
 * creator hiding comments on their own post, comment links, and sharing a comment as a take (with Reactions on).
 * Comments are written through the same function as before. Off, the post page shows comments exactly as before.
 */

/** Threaded conversations are on and the server has them. */
export function useConversationsOn(): boolean {
  const f = useFeaturesState()
  return f?.conversations === true && f?.conversationsAvailable === true
}
function useConversationsKnown(): boolean {
  return useFeaturesState()?.conversationsAvailable === true
}

export const commentPath = (postId: string, commentId: string) => `/app/post/${encodeURIComponent(postId)}?comment=${encodeURIComponent(commentId)}`
export const commentTakePath = (postId: string, commentId: string) => `${takePath(postId)}&comment=${encodeURIComponent(commentId)}`

const MENU_ROW =
  'flex min-h-12 w-full items-center gap-3 rounded-xl px-3 text-left text-body font-semibold text-ink-900 hover:bg-ink-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-500'
const BUTTON = 'inline-flex min-h-9 items-center gap-1.5 rounded-full px-2.5 text-meta font-semibold text-ink-600 hover:bg-ink-100 hover:text-ink-900 disabled:opacity-60'

/** A quoted comment: in a take's card, and above the composer when sharing one. */
export function CommentQuote({ author, body, createdAt, to }: { author: { displayName: string } | null; body: string; createdAt: string; to?: string }) {
  const inner = (
    <>
      <p className="truncate text-meta text-sp-muted">
        <span className="font-semibold text-ink-900">{author?.displayName ?? 'A member'}</span> commented · <When iso={createdAt} />
      </p>
      <p className="mt-1 line-clamp-4 whitespace-pre-wrap break-words text-body text-sp-ink">{commentText(body)}</p>
    </>
  )
  return to ? (
    <Link to={to} className="block rounded-media border-l-4 border-brand-300 bg-paper px-3.5 py-2.5 hover:bg-ink-50" data-testid="take-comment" aria-label={`Comment by ${author?.displayName ?? 'a member'}`}>
      {inner}
    </Link>
  ) : (
    <div className="rounded-media border-l-4 border-brand-300 bg-paper px-3.5 py-2.5" data-testid="take-comment">
      {inner}
    </div>
  )
}

// The comments takes quote, read in batches like the take cards (reactions.tsx), kept a minute.
type Store = {
  info: Map<string, { value: TakeComment | null; at: number }>
  request(id: string): void
  subscribe(fn: () => void): () => void
}
const stores = new WeakMap<object, Store>()
function takeCommentStore(api: ReturnType<typeof useAppApi>): Store {
  const known = stores.get(api)
  if (known) return known
  const queue = new Set<string>()
  const listeners = new Set<() => void>()
  let timer: ReturnType<typeof setTimeout> | null = null
  const store: Store = {
    info: new Map(),
    request(id) {
      const have = store.info.get(id)
      if (!api.takeComments || queue.has(id) || (have && Date.now() - have.at < 60_000)) return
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
      const got = (await api.takeComments?.(ids)) ?? {}
      const at = Date.now()
      for (const id of ids) store.info.set(id, { value: got[id] ?? null, at })
    } catch {
      // An extra: the take still shows its original without it.
    }
    for (const fn of listeners) fn()
  }
  stores.set(api, store)
  return store
}

/** In a take's card: the comment it shares, when it shares one (read only where the server has Package D). */
export function TakeCommentLine({ postId }: { postId: string }) {
  const api = useAppApi()
  const enabled = useConversationsKnown()
  const store = takeCommentStore(api)
  const [, bump] = useState(0)
  useEffect(() => (enabled ? store.subscribe(() => bump((v) => v + 1)) : undefined), [store, enabled])
  useEffect(() => {
    if (enabled) store.request(postId)
  }, [store, postId, enabled])
  const info = enabled ? (store.info.get(postId)?.value ?? null) : null
  if (!info) return null
  if (!info.comment) {
    return (
      <p className="rounded-media border border-dashed border-card-edge px-3.5 py-2.5 text-meta text-sp-muted" data-testid="take-comment-gone">
        {info.state === 'removed' ? 'The shared comment is no longer available.' : "The shared comment isn't available."}
        {info.author && (
          <>
            {' '}
            It was written by <MemberLink member={info.author} />.
          </>
        )}
      </p>
    )
  }
  return <CommentQuote author={info.author} body={info.comment.body} createdAt={info.comment.createdAt} to={commentPath(info.comment.postId, info.comment.id)} />
}

/** Create with ?take=<post>&comment=<comment>: the comment being shared, while conversations are on. */
export function useSharedComment(postId: string | null): { id: string | null; comment: ConversationComment | null; loading: boolean } {
  const api = useAppApi()
  const on = useConversationsOn()
  const [params] = useSearchParams()
  const id = on && postId ? params.get('comment') : null
  const [state, setState] = useState<{ comment: ConversationComment | null; loading: boolean }>({ comment: null, loading: false })
  useEffect(() => {
    if (!id || !postId || !api.conversation) return setState({ comment: null, loading: false })
    let live = true
    setState({ comment: null, loading: true })
    api.conversation(postId).then(
      (c) => live && setState({ comment: c?.comments.find((x) => x.id === id && !x.hidden) ?? null, loading: false }),
      () => live && setState({ comment: null, loading: false }),
    )
    return () => {
      live = false
    }
  }, [api, id, postId])
  return { id, ...state }
}

type Thread = { root: ConversationComment; replies: ConversationComment[] }

function threadsOf(c: Conversation): Thread[] {
  const roots = c.comments.filter((x) => !x.rootId)
  const byRoot = new Map<string, ConversationComment[]>()
  for (const x of c.comments) {
    if (!x.rootId) continue
    const list = byRoot.get(x.rootId) ?? []
    list.push(x)
    byRoot.set(x.rootId, list)
  }
  const threads = roots.map((root) => ({ root, replies: byRoot.get(root.id) ?? [] }))
  // The pinned comment first; then in order, as the server gave them.
  const pinned = threads.findIndex((t) => t.root.id === c.pinnedId)
  if (pinned > 0) threads.unshift(...threads.splice(pinned, 1))
  return threads
}

const STATE_LABEL: Record<ConversationState, string> = { following: 'Following', muted: 'Muted', none: 'Follow' }

/** The post page's conversation while conversations are on (PostPage keeps the old list otherwise). */
export function ConversationSection({
  post,
  onChanged,
  variant = 'page',
  onCount,
}: {
  post: Post
  onChanged: () => Promise<unknown>
  /** 'sheet' (SP-PRODUCT-004 slide-up conversations): no heading of its own (the sheet has one), the composer last. */
  variant?: 'page' | 'sheet'
  /** How many comments the member can see, each time the conversation loads. */
  onCount?: (n: number) => void
}) {
  const api = useAppApi()
  const recognize = useRecognize()
  const toast = useToast()
  const [params] = useSearchParams()
  const target = params.get('comment')
  const conv = useLoad(() => api.conversation?.(post.id) ?? Promise.resolve(null), [api, post.id])
  const [replyTo, setReplyTo] = useState<string | null>(null)
  const [error, setError] = useState<unknown>(null)
  // What was unread when the page opened stays marked as new while the member reads it.
  const seen = useRef<{ readAt: string | null; unread: number } | null>(null)
  const c = conv.data ?? null
  if (c && seen.current === null) seen.current = { readAt: c.readAt, unread: c.unread }
  const marked = useRef(false)
  useEffect(() => {
    if (!c || !c.enabled || marked.current || !api.markConversationRead) return
    marked.current = true
    void api
      .markConversationRead(post.id)
      .then(() => window.dispatchEvent(new Event('splitpost:conversation-read')))
      .catch(() => undefined)
  }, [api, c, post.id])
  // A comment link: once the conversation is on screen, bring that comment into view.
  useEffect(() => {
    if (!c || !target) return
    const el = document.getElementById(`comment-${target}`)
    el?.scrollIntoView?.({ block: 'center' })
    el?.focus?.({ preventScroll: true })
  }, [c, target])
  const threads = useMemo(() => (c ? threadsOf(c) : []), [c])
  const countRef = useRef(onCount)
  countRef.current = onCount
  useEffect(() => {
    if (c) countRef.current?.(c.comments.length)
  }, [c])
  const sheet = variant === 'sheet'

  async function act(fn: () => Promise<unknown>, done?: string) {
    setError(null)
    try {
      await fn()
      await Promise.all([conv.reload(), onChanged()])
      if (done) toast({ tone: 'success', title: done })
    } catch (e) {
      setError(e)
    }
  }
  async function setState(next: ConversationState) {
    if (!api.setConversationState) return
    await act(() => api.setConversationState!(post.id, next), next === 'following' ? 'Following this conversation' : next === 'muted' ? 'Conversation muted' : undefined)
  }

  const writeBox = (
      <CommentComposer
        post={post}
        parent={null}
        label="Write a comment"
        placeholder={post.isMine ? 'Add a comment…' : `Reply to ${post.author.displayName.split(/\s+/)[0] || post.author.displayName}…`}
        submitLabel="Comment"
        onDone={async (text) => {
          if (text.trim()) void recognize({ postId: post.id, action: 'meaningful_comment' })
          await Promise.all([conv.reload(), onChanged()])
        }}
      />
  )
  // Splitpost v8.3: a comment photo open full screen, and a report started from it.
  const [viewing, setViewing] = useState<{ comment: ConversationComment; links: PhotoLinks } | null>(null)
  const [reportingPhoto, setReportingPhoto] = useState<ConversationComment | null>(null)
  const moderation = useModeration()
  const openPhoto = useCallback((comment: ConversationComment, links: PhotoLinks) => setViewing({ comment, links }), [])
  const viewer = viewing && c && (
    <CommentPhotoViewer
      comment={viewing.comment}
      links={viewing.links}
      context={photoContext(viewing.comment, post)}
      onClose={() => setViewing(null)}
      onReply={c.enabled && !viewing.comment.hidden ? () => setReplyTo(viewing.comment.id) : undefined}
      onCopyLink={() => void copyCommentLink(post.id, viewing.comment.id, toast)}
      onReport={!viewing.comment.isMine && moderation.available ? () => setReportingPhoto(viewing.comment) : undefined}
    />
  )
  // In the sheet the box stays at the bottom, as in familiar apps, after the threads in reading and focus order.
  const composer = sheet ? (
    <div className="sticky bottom-0 -mx-[18px] mt-3 border-t border-hairline bg-card px-[18px] pt-3" data-testid="conversation-composer">
      {writeBox}
    </div>
  ) : (
    // v8o-composer: v8 (design_v3) pins it at the foot of the post page (v8/other.css); no style while off.
    <Card className="mb-3 p-4 v8o-composer">{writeBox}</Card>
  )

  return (
    <section aria-labelledby={sheet ? undefined : 'comments-title'} className={clsx('flex flex-col', !sheet && 'mt-6')} data-testid="conversation" data-variant={variant}>
      <div className={clsx('mb-3 flex flex-wrap items-center gap-2', sheet ? 'justify-end' : 'justify-between')}>
        {!sheet && (
          <h2 id="comments-title" className="font-display text-lg font-bold text-ink-900">
            Comments
          </h2>
        )}
        {c && (
          <div className="flex items-center gap-1" data-testid="conversation-state" data-state={c.state}>
            <button
              type="button"
              className={clsx(BUTTON, c.state === 'following' && 'bg-brand-50 text-brand-700')}
              aria-pressed={c.state === 'following'}
              onClick={() => void setState(c.state === 'following' ? 'none' : 'following')}
              data-testid="conversation-follow"
            >
              <BellRing className="size-4" aria-hidden="true" /> {c.state === 'following' ? STATE_LABEL.following : STATE_LABEL.none}
            </button>
            <button
              type="button"
              className={clsx(BUTTON, c.state === 'muted' && 'bg-ink-100 text-ink-900')}
              aria-pressed={c.state === 'muted'}
              onClick={() => void setState(c.state === 'muted' ? 'none' : 'muted')}
              data-testid="conversation-mute"
            >
              <BellOff className="size-4" aria-hidden="true" /> {c.state === 'muted' ? 'Muted' : 'Mute'}
            </button>
          </div>
        )}
      </div>
      {seen.current && seen.current.unread > 0 && (
        <p className="mb-3 rounded-2xl bg-brand-50 px-4 py-2.5 text-meta font-semibold text-brand-800" data-testid="conversation-unread">
          {seen.current.unread === 1 ? '1 new reply since you last read this' : `${seen.current.unread} new replies since you last read this`}
        </p>
      )}
      {!sheet && composer}
      {error !== null && (
        <div className="mb-3">
          <ErrorNote error={error} />
        </div>
      )}
      {conv.error !== null && <ErrorNote error={conv.error} />}
      {c && threads.length === 0 && <Message tone="info">No comments yet.</Message>}
      {c && threads.length > 0 && (
        <ul className="space-y-2" data-testid="conversation-threads">
          {threads.map((t) => (
            <li key={t.root.id}>
              <Card className="p-4">
                <CommentRow
                  post={post}
                  conv={c}
                  comment={t.root}
                  isNew={isNew(t.root, seen.current?.readAt ?? null)}
                  highlighted={target === t.root.id}
                  onReply={() => setReplyTo(replyTo === t.root.id ? null : t.root.id)}
                  act={act}
                  onOpenPhoto={openPhoto}
                />
                {t.replies.length > 0 && (
                  <ul className="mt-3 space-y-3 border-l-2 border-ink-100 pl-3 sm:ml-10" data-testid="conversation-replies">
                    {t.replies.map((r) => (
                      <li key={r.id}>
                        <CommentRow
                          post={post}
                          conv={c}
                          comment={r}
                          isNew={isNew(r, seen.current?.readAt ?? null)}
                          highlighted={target === r.id}
                          onReply={() => setReplyTo(replyTo === r.id ? null : r.id)}
                          act={act}
                          onOpenPhoto={openPhoto}
                        />
                        {replyTo === r.id && <ReplyBox post={post} parent={r} onDone={async () => { setReplyTo(null); await Promise.all([conv.reload(), onChanged()]) }} />}
                      </li>
                    ))}
                  </ul>
                )}
                {replyTo === t.root.id && <ReplyBox post={post} parent={t.root} onDone={async () => { setReplyTo(null); await Promise.all([conv.reload(), onChanged()]) }} />}
              </Card>
            </li>
          ))}
        </ul>
      )}
      {sheet && composer}
      {viewer}
      {reportingPhoto && <ReportDialog target="comment" targetId={reportingPhoto.id} name={reportingPhoto.author.displayName} onClose={() => setReportingPhoto(null)} />}
    </section>
  )
}

/** The viewer's line after the time: "replying to Amara on Theo's post", or "on Theo's post" (or "on your post"). */
export function photoContext(comment: ConversationComment, post: Post): string {
  const whose = post.isMine ? 'your post' : `${post.author.displayName.split(/\s+/)[0] || post.author.displayName}'s post`
  return comment.replyTo && comment.rootId ? `replying to ${comment.replyTo.displayName.split(/\s+/)[0] || comment.replyTo.displayName} on ${whose}` : `on ${whose}`
}

async function copyCommentLink(postId: string, commentId: string, toast: ReturnType<typeof useToast>) {
  const url = `${window.location.origin}${commentPath(postId, commentId)}`
  try {
    await navigator.clipboard.writeText(url)
    toast({ tone: 'success', title: 'Link copied' })
  } catch {
    toast({ tone: 'info', title: 'Copy this link', body: url })
  }
}

/**
 * The comment box (the page's foot bar, the sheet's foot and replies), with the photo button while comment photos are
 * on (Splitpost v8.3). Without a photo it writes exactly as before (app_add_conversation_comment); with one, the photo
 * is uploaded and the comment written with app_add_comment_photo (words optional).
 */
function CommentComposer({
  post,
  parent,
  label,
  placeholder,
  submitLabel,
  inline = false,
  autoFocus = false,
  onDone,
}: {
  post: Post
  parent: ConversationComment | null
  label: string
  placeholder: string
  submitLabel: string
  inline?: boolean
  autoFocus?: boolean
  onDone: (text: string) => Promise<void>
}) {
  const api = useAppApi()
  const photosOn = useCommentPhotosOn()
  const form = useRef<HTMLFormElement>(null)
  const [resend, setResend] = useState(0)
  const draft = useCommentPhotoDraft({ enabled: photosOn, sendWords: () => setResend((n) => n + 1) })
  // "Send words only" / "Try again": submit once the tray has updated (the photo removed, or the problem cleared).
  useEffect(() => {
    if (resend > 0) form.current?.requestSubmit?.()
  }, [resend])
  return (
    <TextComposer
      label={label}
      placeholder={placeholder}
      max={LIMITS.comment}
      submitLabel={submitLabel}
      rows={2}
      counter={false}
      autoFocus={autoFocus}
      variant={inline ? 'inline' : 'default'}
      leading={draft.photoButton}
      tray={draft.tray}
      allowEmpty={draft.attached}
      requestKey={draft.requestKey}
      locked={draft.preparing}
      formRef={form}
      quietError={(e) => e instanceof PhotoTrayError}
      onSubmit={async (text, requestId) => {
        if (draft.attached) await draft.send(post.id, text, requestId, parent?.id ?? null)
        else if (parent) await api.addConversationComment!(post.id, text, requestId, parent.id)
        else await api.addConversationComment!(post.id, text, requestId)
        await onDone(text)
      }}
    />
  )
}

function isNew(x: ConversationComment, readAt: string | null): boolean {
  return !x.isMine && readAt !== null && x.createdAt > readAt
}

function ReplyBox({ post, parent, onDone }: { post: Post; parent: ConversationComment; onDone: () => Promise<void> }) {
  const recognize = useRecognize()
  return (
    <div className="mt-3 sm:ml-10" data-testid="reply-box">
      <CommentComposer
        post={post}
        parent={parent}
        label={`Reply to ${parent.author.displayName}`}
        placeholder={`Reply to ${parent.author.displayName.split(/\s+/)[0] || parent.author.displayName}…`}
        submitLabel="Reply"
        autoFocus
        inline
        onDone={async (text) => {
          if (text.trim()) void recognize({ postId: post.id, action: 'meaningful_comment' })
          await onDone()
        }}
      />
    </div>
  )
}

function CommentRow({
  post,
  conv,
  comment,
  isNew: fresh,
  highlighted,
  onReply,
  act,
  onOpenPhoto,
}: {
  post: Post
  conv: Conversation
  comment: ConversationComment
  isNew: boolean
  highlighted: boolean
  onReply: () => void
  act: (fn: () => Promise<unknown>, done?: string) => Promise<void>
  /** Splitpost v8.3: opens the comment's photo full screen. */
  onOpenPhoto?: (comment: ConversationComment, links: PhotoLinks) => void
}) {
  const api = useAppApi()
  const toast = useToast()
  const navigate = useNavigate()
  const reactionsOn = useReactionsOn()
  const takeInfo = usePostReaction(post.id)
  const pinned = conv.pinnedId === comment.id
  const isRoot = !comment.rootId
  const [confirmDelete, setConfirmDelete] = useState(false)
  const deleteButton = useRef<HTMLButtonElement>(null)
  // SP-PRODUCT-004 (comment options concept): under design_v2 the less used actions move into one options sheet.
  const v2 = useDesignV2On()
  const moderation = useModeration()
  const [menuOpen, setMenuOpen] = useState(false)
  const [reporting, setReporting] = useState(false)
  const moreButton = useRef<HTMLButtonElement>(null)
  // Close the options first, then act, so focus is back on the comment before a toast or another sheet.
  const choose = (fn: () => void) => () => {
    setMenuOpen(false)
    fn()
  }
  const canShare = reactionsOn && !comment.hidden && !post.isMine && takeInfo?.takeAllowed === true && !!api.createCommentReaction
  async function copyLink() {
    const url = `${window.location.origin}${commentPath(post.id, comment.id)}`
    try {
      await navigator.clipboard.writeText(url)
      toast({ tone: 'success', title: 'Link copied' })
    } catch {
      toast({ tone: 'info', title: 'Copy this link', body: url })
    }
  }
  return (
    <div
      id={`comment-${comment.id}`}
      tabIndex={-1}
      className={clsx('flex items-start gap-3 rounded-xl outline-none', highlighted && 'ring-2 ring-brand-300 ring-offset-4')}
      data-testid="comment"
      data-comment-id={comment.id}
      data-highlighted={highlighted || undefined}
    >
      <MemberAvatarLink member={comment.author} size={isRoot ? 32 : 28} />
      <div className="min-w-0 flex-1">
        {pinned && (
          <p className="mb-0.5 inline-flex items-center gap-1 text-caption font-semibold text-brand-700" data-testid="comment-pinned">
            <Pin className="size-3.5" aria-hidden="true" /> Pinned by the creator
          </p>
        )}
        <p className="text-meta leading-tight text-ink-500">
          <MemberLink member={comment.author} className="text-body" />{' '}
          {profilePath(comment.author) && (
            <>
              <MemberUsername member={comment.author} /> ·{' '}
            </>
          )}
          {!profilePath(comment.author) && '· '}
          <When iso={comment.createdAt} />
          {fresh && (
            <span className="ml-1.5 rounded-full bg-brand-100 px-1.5 py-0.5 text-caption font-semibold text-brand-800" data-testid="comment-new">
              New
            </span>
          )}
        </p>
        {comment.replyTo && !isRoot && (
          <p className="mt-0.5 text-caption text-sp-muted" data-testid="comment-reply-to">
            Replying to <MemberLink member={comment.replyTo} />
          </p>
        )}
        {comment.hidden && (
          <p className="mt-1 inline-flex items-center gap-1 text-caption font-semibold text-ink-600" data-testid="comment-hidden">
            <EyeOff className="size-3.5" aria-hidden="true" />
            {conv.isCreator ? 'Hidden from others' : 'Hidden by the creator: only you and they can see it'}
          </p>
        )}
        {comment.body !== '' && (
          <p className={clsx('mt-1 whitespace-pre-wrap break-words text-body leading-relaxed text-ink-800', comment.hidden && 'opacity-70')}>{comment.body}</p>
        )}
        {comment.media && <CommentPhoto comment={comment} reply={!isRoot} onOpen={(links) => onOpenPhoto?.(comment, links)} />}
        {v2 ? (
          <div className="-ml-2.5 mt-1 flex flex-wrap items-center gap-0.5">
            {conv.enabled && !comment.hidden && (
              <button type="button" className={BUTTON} onClick={onReply} aria-label={`Reply to ${comment.author.displayName}`} data-testid="comment-reply">
                <Reply className="size-4" aria-hidden="true" /> Reply
              </button>
            )}
            <button
              ref={moreButton}
              type="button"
              className={BUTTON}
              onClick={() => setMenuOpen(true)}
              aria-label={`More options for this comment by ${comment.author.displayName}`}
              aria-haspopup="dialog"
              data-testid="comment-more"
            >
              <MoreHorizontal className="size-4" aria-hidden="true" />
            </button>
            <Sheet open={menuOpen} onClose={() => setMenuOpen(false)} title={`Comment by ${comment.author.displayName}`} testId="comment-options">
              <div className="grid gap-0.5 pb-2" data-testid="comment-options-list">
                {conv.enabled && conv.isCreator && isRoot && !comment.hidden && api.pinComment && (
                  <button
                    type="button"
                    className={MENU_ROW}
                    onClick={choose(() => void act(() => api.pinComment!(comment.id, !pinned), pinned ? 'Unpinned' : 'Pinned to the top'))}
                    data-testid={pinned ? 'comment-unpin' : 'comment-pin'}
                  >
                    {pinned ? <PinOff className="size-5" aria-hidden="true" /> : <Pin className="size-5" aria-hidden="true" />} {pinned ? 'Unpin' : 'Pin to the top'}
                  </button>
                )}
                {conv.enabled && conv.isCreator && !comment.isMine && api.hideComment && (
                  <button
                    type="button"
                    className={MENU_ROW}
                    onClick={choose(() => void act(() => api.hideComment!(comment.id, !comment.hidden), comment.hidden ? 'Shown again' : 'Hidden from others'))}
                    data-testid={comment.hidden ? 'comment-show' : 'comment-hide'}
                  >
                    {comment.hidden ? <Eye className="size-5" aria-hidden="true" /> : <EyeOff className="size-5" aria-hidden="true" />}{' '}
                    {comment.hidden ? 'Show on your post again' : 'Hide from your post'}
                  </button>
                )}
                {!comment.hidden && (
                  <button type="button" className={MENU_ROW} onClick={choose(() => void copyLink())} data-testid="comment-link">
                    <Link2 className="size-5" aria-hidden="true" /> Copy link
                  </button>
                )}
                {canShare && (
                  <button type="button" className={MENU_ROW} onClick={choose(() => navigate(commentTakePath(post.id, comment.id)))} data-testid="comment-share-take">
                    <MessageSquareQuote className="size-5" aria-hidden="true" /> Share as your reaction
                  </button>
                )}
                {comment.isMine && (
                  <button type="button" className={clsx(MENU_ROW, 'text-danger')} onClick={choose(() => setConfirmDelete(true))} data-testid="comment-delete">
                    <Trash2 className="size-5" aria-hidden="true" /> {comment.parentId ? 'Delete reply' : 'Delete comment'}
                  </button>
                )}
                {!comment.isMine && moderation.available && (
                  <button type="button" className={MENU_ROW} onClick={choose(() => setReporting(true))} data-testid="comment-report">
                    <Flag className="size-5" aria-hidden="true" /> Report
                  </button>
                )}
              </div>
            </Sheet>
            {comment.isMine && (
              <ConfirmSheet
                open={confirmDelete}
                title={comment.parentId ? 'Delete reply?' : 'Delete comment?'}
                description="This will permanently remove it from the conversation. This action cannot be undone."
                confirmLabel={comment.parentId ? 'Delete reply' : 'Delete comment'}
                busyLabel="Deleting…"
                onConfirm={async () => {
                  await api.deleteComment(comment.id)
                  void act(() => Promise.resolve(), comment.parentId ? 'Reply deleted' : 'Comment deleted')
                }}
                onClose={() => setConfirmDelete(false)}
                returnFocus={moreButton}
                testId="delete-comment"
              />
            )}
            {reporting && <ReportDialog target="comment" targetId={comment.id} name={comment.author.displayName} onClose={() => setReporting(false)} />}
          </div>
        ) : (
        <div className="-ml-2.5 mt-1 flex flex-wrap items-center gap-0.5">
          {conv.enabled && !comment.hidden && (
            <button type="button" className={BUTTON} onClick={onReply} aria-label={`Reply to ${comment.author.displayName}`} data-testid="comment-reply">
              <Reply className="size-4" aria-hidden="true" /> Reply
            </button>
          )}
          {!comment.hidden && (
            <button type="button" className={BUTTON} onClick={() => void copyLink()} aria-label="Copy a link to this comment" data-testid="comment-link">
              <Link2 className="size-4" aria-hidden="true" /> Link
            </button>
          )}
          {canShare && (
            <button type="button" className={BUTTON} onClick={() => navigate(commentTakePath(post.id, comment.id))} data-testid="comment-share-take">
              <MessageSquareQuote className="size-4" aria-hidden="true" /> Share as your reaction
            </button>
          )}
          {conv.enabled && conv.isCreator && isRoot && !comment.hidden && api.pinComment && (
            <button
              type="button"
              className={BUTTON}
              onClick={() => void act(() => api.pinComment!(comment.id, !pinned), pinned ? 'Unpinned' : 'Pinned to the top')}
              data-testid={pinned ? 'comment-unpin' : 'comment-pin'}
            >
              {pinned ? <PinOff className="size-4" aria-hidden="true" /> : <Pin className="size-4" aria-hidden="true" />} {pinned ? 'Unpin' : 'Pin'}
            </button>
          )}
          {conv.enabled && conv.isCreator && !comment.isMine && api.hideComment && (
            <button
              type="button"
              className={BUTTON}
              onClick={() => void act(() => api.hideComment!(comment.id, !comment.hidden), comment.hidden ? 'Shown again' : 'Hidden from others')}
              data-testid={comment.hidden ? 'comment-show' : 'comment-hide'}
            >
              {comment.hidden ? <Eye className="size-4" aria-hidden="true" /> : <EyeOff className="size-4" aria-hidden="true" />} {comment.hidden ? 'Show' : 'Hide'}
            </button>
          )}
          {comment.isMine && (
            <>
              <button
                ref={deleteButton}
                type="button"
                className={BUTTON}
                onClick={() => setConfirmDelete(true)}
                aria-label={comment.parentId ? 'Delete reply' : 'Delete comment'}
                data-testid="comment-delete"
              >
                <Trash2 className="size-4" aria-hidden="true" /> Delete
              </button>
              {/* SP-PRODUCT-004: confirmed in view, like deleting a post. */}
              <ConfirmSheet
                open={confirmDelete}
                title={comment.parentId ? 'Delete reply?' : 'Delete comment?'}
                description="This will permanently remove it from the conversation. This action cannot be undone."
                confirmLabel={comment.parentId ? 'Delete reply' : 'Delete comment'}
                busyLabel="Deleting…"
                onConfirm={async () => {
                  await api.deleteComment(comment.id)
                  void act(() => Promise.resolve(), comment.parentId ? 'Reply deleted' : 'Comment deleted')
                }}
                onClose={() => setConfirmDelete(false)}
                returnFocus={deleteButton}
                testId="delete-comment"
              />
            </>
          )}
          {!comment.isMine && <ReportButton target="comment" targetId={comment.id} name={comment.author.displayName} />}
        </div>
        )}
      </div>
    </div>
  )
}

