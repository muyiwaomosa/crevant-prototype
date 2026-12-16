import clsx from 'clsx'
import { useCallback, useEffect, useId, useRef, useState, type FormEvent, type SetStateAction } from 'react'
import { LinkedText } from '../lib/linkify'
import { Link } from 'react-router-dom'
import { Check, EyeOff, Heart, MessageSquare, MoreHorizontal, Pencil, Plus, Repeat2, Sparkles, Trash2 } from 'lucide-react'
import { useProgressFeedback } from './recognition'
import { useProgressContext } from './journey'
import { Card, Chip, buttonClass, isInSheet, useToast, type AvatarRing } from '../components/ui'
import { Message } from '../public/auth/AuthUi'
import { relativeTime } from '../lib/time'
import { AppApiError, LIMITS, messageFor, newRequestId, type FollowSource, type MemberSummary, type Post, type ResurfacedPost } from './api'
import { useAppApi, useMaybeAppApi } from './AppApiContext'
import { cacheKeyOf, forgetPostLists, readLoadCache, writeLoadCache, type LoadCacheOptions } from './loadCache'
import { useTrackView } from './ViewTracker'
import { LoyaltyCardLine, usePostReading } from './loyaltyReading'
import { ReportButton } from './moderation'
import { ConfirmSheet } from './confirm'
import { ReplaceSheet, isCliqueFull } from './cliqueLimit'
import { forgetPublished } from './recentPosts'
import { PictureAvatar } from './avatars'
import { PhotoThumb, PostPhoto } from './media'
import { PostVideo, VideoThumb } from './video'
import { EditPost, PostMetaLine, RepostButton, SaveButton, ShareAction, actionClass, usePostMeta } from './content'
import { InlineComments, useInlineComments } from './inlineComments'
import { ConversationSheet } from './conversationSheet'
import { useConversationsOn } from './conversations'
import { PostViewsButton } from './postInsights'
import { PostTags, usePostLayout, usePostTopics } from './postTopics'
import { OfficialBadge, useIsOfficial } from './officialContext'
import { SampleCreatorBadge } from './sampleCreators'
import { OfficialWelcomeBody, isWelcomeText } from './officialWelcome'
import { PostReactionLines, takePath, usePostReaction, useReactionsOn } from './reactions'
import { useDesignV2On } from './designV2'
import { formatTextPost } from './textPostFormat'
import { SURFACE, StyledText, charOffset, usePostStyle } from './postStyle'
import { MentionSuggestions, activeMention, insertMention } from './mentionSuggest'
import { useFeaturesState } from './onboarding'

export function MemberAvatar({ member, size = 40, ring, className }: { member: MemberSummary; size?: number; ring?: AvatarRing; className?: string }) {
  return <PictureAvatar id={member.id} name={member.displayName} size={size} ring={ring} className={className} />
}

/**
 * A member's profile address, or null when the app must not link to them.
 * The server already leaves out blocked, suspended, deleted and incomplete
 * accounts (social.visible_members); anything that still arrives without a
 * valid username is treated the same way: shown as plain text, never linked.
 */
export function profilePath(member: { username?: string | null } | null | undefined): string | null {
  const u = member?.username
  return typeof u === 'string' && /^[a-z0-9_]{1,30}$/.test(u) ? `/app/u/${u}` : null
}

/**
 * The profile picture, linking to the profile. Plain, unlinked, for a member the app can't link to.
 * Named "<name>'s profile" by visually hidden text, not aria-label: the picture (or its
 * initials) is hidden from assistive technology, so the link's name is exactly that text and
 * never conflicts with initials shown on screen (WCAG 2.5.3, axe label-content-name-mismatch).
 */
export function MemberAvatarLink({ member, size = 40, ring, className }: { member: MemberSummary; size?: number; ring?: AvatarRing; className?: string }) {
  const to = profilePath(member)
  if (!to) return <MemberAvatar member={member} size={size} ring={ring} className={className} />
  return (
    <Link
      to={to}
      className="relative inline-flex shrink-0 rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500"
      data-testid="member-avatar-link"
    >
      <MemberAvatar member={member} size={size} ring={ring} className={className} />
      <span className="sr-only">{`${member.displayName}'s profile`}</span>
    </Link>
  )
}

/**
 * The display name, linking to the profile; plain text for a member the app can't link to.
 * The official account's name always carries its "Official" badge, outside the link, so the
 * badge sits beside the name wherever a name appears (posts, comments, reposts, Discover,
 * Clique and following lists). The badge comes only from the server's designation.
 * A Splitpost-managed sample creator's name carries "Sample creator, run by Splitpost"
 * the same way (SP-ACT-001 R2.5); `short` shows "Sample creator" on a narrow row, with
 * the full wording kept as its accessible name.
 */
export function MemberLink({ member, className, short = false }: { member: MemberSummary; className?: string; short?: boolean }) {
  const to = profilePath(member)
  const name = !to ? (
    <span className={clsx('font-semibold text-ink-900', className)}>{member.displayName}</span>
  ) : (
    <Link to={to} className={clsx('font-semibold text-ink-900 hover:underline', className)}>
      {member.displayName}
    </Link>
  )
  return (
    <>
      {name}
      <OfficialBadge memberId={member.id} className="ml-1.5" />
      {/* SP-ACT-001 R2.5 (D12): a Splitpost-managed sample creator, from the server's list only. */}
      <SampleCreatorBadge memberId={member.id} short={short} className="ml-1.5" />
    </>
  )
}

/** "@username", linking to the profile. Nothing for a member the app can't link to. */
export function MemberUsername({ member, className }: { member: MemberSummary; className?: string }) {
  const to = profilePath(member)
  if (!to) return null
  return (
    <Link to={to} className={clsx('hover:underline', className)} data-testid="member-username">
      @{member.username}
    </Link>
  )
}

/**
 * SP-UX-002 v1.3 S5: the label above a Home suggestion (a post from someone the member does not follow), saying why
 * it is there, with Follow for its creator. Shown only on rows the server marked as suggestions.
 */
function SuggestionLine({ post, onFollowed }: { post: Post; onFollowed?: () => void }) {
  const api = useAppApi()
  const [state, setState] = useState<'idle' | 'busy' | 'done'>('idle')
  const [error, setError] = useState<unknown>(null)
  if (!post.suggestion) return null
  async function follow() {
    if (state !== 'idle') return
    setState('busy')
    setError(null)
    try {
      // Its own source, so the founder sees follows from suggestions apart (AC-10-2); no point or reward reads it.
      await api.follow(post.author.id, 'suggestion')
      setState('done')
      onFollowed?.()
    } catch (e) {
      setError(e)
      setState('idle')
    }
  }
  return (
    <div className="mb-2" data-testid="suggestion-label">
      <div className="flex items-center gap-2">
        <p className="flex min-w-0 flex-1 items-center gap-1.5 text-meta font-semibold text-sp-secondary-text">
          <Sparkles className="size-4 shrink-0" aria-hidden="true" />
          <span className="min-w-0">{post.suggestion.label}</span>
        </p>
        <button
          type="button"
          onClick={follow}
          disabled={state !== 'idle'}
          aria-label={state === 'done' ? `Following ${post.author.displayName}` : `Follow ${post.author.displayName}`}
          className={clsx(buttonClass(state === 'done' ? 'secondary' : 'primary'), 'h-8 shrink-0 px-3 text-meta')}
        >
          {state === 'done' ? (
            <>
              <Check className="size-4" aria-hidden="true" /> Following
            </>
          ) : state === 'busy' ? (
            'Following…'
          ) : (
            'Follow'
          )}
        </button>
      </div>
      {error !== null && <ErrorNote error={error} />}
    </div>
  )
}

/** SP-UX-002 v1.3 S5: "Show fewer posts like this" on a Home suggestion: that topic is not suggested for 30 days. */
function ShowFewerItem({ topic, onDone }: { topic: string; onDone: (topic: string) => void }) {
  const api = useAppApi()
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  async function choose() {
    if (busy || !api.homeShowFewer) return
    setBusy(true)
    try {
      if (await api.homeShowFewer(topic)) {
        onDone(topic)
        toast({ tone: 'success', title: 'Got it. You’ll see fewer posts like this.' })
      }
    } catch (e) {
      toast({ tone: 'danger', title: messageFor(e) })
    } finally {
      setBusy(false)
    }
  }
  return (
    <button type="button" onClick={choose} disabled={busy} className={menuItemClass}>
      <EyeOff className="size-4" aria-hidden="true" /> Show fewer posts like this
    </button>
  )
}

/** Shows a time like "3h ago", with the full date on hover. */
export function When({ iso }: { iso: string }) {
  const ts = Date.parse(iso)
  return (
    <time dateTime={iso} title={new Date(ts).toLocaleString()}>
      {relativeTime(ts, Date.now())}
    </time>
  )
}

export function ErrorNote({ error }: { error: unknown }) {
  // An unknown error keeps the database's SQLSTATE as an attribute only (for diagnosis; the text stays the same).
  const sqlstate = error instanceof AppApiError ? error.sqlstate : undefined
  return (
    <div className="contents" data-testid="error-note" data-error-code={sqlstate}>
      <Message tone="error">{messageFor(error)}</Message>
    </div>
  )
}

/**
 * One post: the approved preview's card (.post, direction B). White, radius
 * 22, a 1px hairline and the soft card shadow, padding 14px 16px 6px; the
 * byline (40px avatar with the Clique ring, name and Clique chip, handle ·
 * time · topic, and "···"), the text at 15/1.55, media inset at radius 16 and
 * 4:3, then the actions in the order every social app uses (SP-UX-001 r2):
 * Like (it earns nothing), Comment (inline, UX-07), Repost (to your
 * followers' Home), Share (outside Splitpost: the sheet), Save and, at the
 * right on your own posts only, the eye with the unique-viewer count, which
 * opens the post's insights (UX-06). The same row on every format (text,
 * photo, video, resurfaced shares) and on the post's own page. Likes update
 * straight away and roll back on failure.
 */
type PostItemProps = {
  post: Post
  onDeleted?: (id: string) => void
  linkToPost?: boolean
  /** Carried to the post's own page (Discover: why it was shown). */
  linkState?: unknown
  /**
   * SP-UX-002 v1.3 S2 (AC-4.5-1): the one post renderer, at two sizes. full:
   * the card above. preview: the smaller card for horizontal rows (approved
   * baseline, Post.dc.html "preview"), the whole card opening the post.
   */
  size?: 'full' | 'preview'
  /**
   * SP-UX-002 v1.3 S5: Home only, on a labelled suggestion with a topic: "Show fewer posts like this" in the "···"
   * menu. Called after the server has recorded it; the list then drops that topic's suggestions.
   */
  onShowFewer?: (topic: string) => void
  /** SP-UX-002 v1.3 S5: Home only, after the member follows a suggested post's creator (Home then refreshes). */
  onFollowed?: () => void
}

export function PostItem({ size = 'full', ...props }: PostItemProps) {
  if (size === 'preview') return <PostPreview post={props.post} linkState={props.linkState} />
  return <FullPost {...props} />
}

/**
 * SP-UX-002 v1.3 S2, with ux13_post_layout on (approved baseline, PostAnatomy):
 * byline, then the picture or video with the eye in its bottom-left corner,
 * then the caption, then up to three public topic tags, then the action row
 * without the eye. A text post sits in a panel with the eye at its bottom
 * left. Off, the card is exactly as described above.
 */
function FullPost({ post, onDeleted, linkToPost = true, linkState, onShowFewer, onFollowed }: Omit<PostItemProps, 'size'>) {
  const api = useAppApi()
  const toast = useToast()
  const layout = usePostLayout()
  const tags = usePostTopics(post.id, layout)
  // Counts as viewed once at least half of it has been on screen for 2 seconds (views.ts).
  const trackView = useTrackView(post.id, !post.isMine)
  // L1: the reading tracker (inert unless reading_sessions is on); the post's own page counts as the page.
  const trackReading = usePostReading(post, !linkToPost)
  const watch = useCallback(
    (el: Element | null) => {
      trackView(el)
      trackReading(el)
    },
    [trackView, trackReading],
  )
  const [liked, setLiked] = useState(post.likedByMe)
  const [likes, setLikes] = useState(post.likeCount)
  const [comments, setComments] = useState(post.commentCount)
  const [busy, setBusy] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const ownMenuButton = useRef<HTMLButtonElement>(null)
  const [editing, setEditing] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const [body, setBody] = useState(post.body)
  const [commentsOpen, toggleComments, closeComments] = useInlineComments(post.id)
  const commentsId = useId()
  useEffect(() => setBody(post.body), [post.body])
  useEffect(() => setComments(post.commentCount), [post.commentCount])
  // The official welcome post shows the visual "How Splitpost works" (officialWelcome.tsx).
  const officialWelcome = useIsOfficial(post.author.id) && isWelcomeText(body)
  // SP-PRODUCT-004 Phase 2 (design_v2): a photo post in a list is drawn edge to edge, its byline and caption over it.
  const v2 = useDesignV2On()
  const reactionsOn = useReactionsOn()
  const reaction = usePostReaction(post.id)
  // SP-PRODUCT-004 (slide-up conversations): with design_v2 and conversations on, comments open in a sheet over the post.
  const conversationsOn = useConversationsOn()
  const commentSheet = v2 && conversationsOn && linkToPost
  const commentsView = commentSheet ? (
    <ConversationSheet post={post} count={comments} onClose={closeComments} onCount={setComments} />
  ) : (
    <InlineComments post={post} id={commentsId} onCount={setComments} />
  )
  // SP-PRODUCT-004A: video posts are immersive too (the same dark media ground, byline and actions in white).
  const immersive = v2 && linkToPost && (post.media?.kind === 'photo' || post.media?.kind === 'video') && !officialWelcome && !editing
  // VISUAL-BASELINE.md: a text post in a list is set by its length and first line break (textPostFormat.ts).
  const editorial = v2 && linkToPost && !post.media && !officialWelcome && !editing && body.trim() !== ''
  // Follow the server's values when they change (a refreshed feed), but never
  // on mount: the first state already holds them, and a like tapped before the
  // card's effects have run must not be undone by them.
  const synced = useRef({ liked: post.likedByMe, likes: post.likeCount })
  useEffect(() => {
    if (synced.current.liked === post.likedByMe && synced.current.likes === post.likeCount) return
    synced.current = { liked: post.likedByMe, likes: post.likeCount }
    setLiked(post.likedByMe)
    setLikes(post.likeCount)
  }, [post.likedByMe, post.likeCount])

  async function toggleLike() {
    if (busy) return
    const next = !liked
    setBusy(true)
    setError(null)
    setLiked(next)
    setLikes((n) => n + (next ? 1 : -1))
    try {
      await (next ? api.like(post.id) : api.unlike(post.id))
    } catch (e) {
      setLiked(!next)
      setLikes((n) => n + (next ? -1 : 1))
      setError(e)
    } finally {
      setBusy(false)
    }
  }

  // SP-PRODUCT-004: confirmed in ConfirmSheet, which keeps itself open with the reason if this throws.
  async function remove() {
    await api.deletePost(post.id)
    // The database has queued the photo's files; this only asks the server to delete them now.
    if (post.media) void api.requestPhotoCleanup().catch(() => undefined)
    forgetPostLists()
    forgetPublished(post.id)
    onDeleted?.(post.id)
    toast({ tone: 'success', title: 'Post deleted' })
  }

  const resurfaced = post as Partial<ResurfacedPost>
  // Home (20261231700000) names up to two reposters and their count; before it, one sharer and the others' count.
  const reposters = post.reposters && post.reposters.length > 0 ? post.reposters : null
  const sharer = reposters?.[0] ?? resurfaced.sharedBy ?? post.repostedBy ?? null
  const ownMenu = post.isMine && !!onDeleted

  const repostLine =
    sharer &&
    (reposters ? (
      <SharedBy by={sharer} second={reposters[1]} others={Math.max(post.reposterCount ?? 0, reposters.length) - 1} />
    ) : (
      <SharedBy by={sharer} others={resurfaced.otherSharers ?? 0} />
    ))
  const menus = (placement: 'above' | 'below') => (
    <>
      {!post.isMine && (
        <OverflowMenu label={`More options for this post by ${post.author.displayName}`} className="-my-1 -mr-2" placement={placement}>
          {post.suggestion?.topic && onShowFewer && <ShowFewerItem topic={post.suggestion.topic} onDone={onShowFewer} />}
          <ReportButton target="post" targetId={post.id} name={post.author.displayName} className="h-10 w-full justify-start rounded-input" />
        </OverflowMenu>
      )}
      {ownMenu && (
        <OverflowMenu label="More options for your post" className="-my-1 -mr-2" placement={placement} closeOnSelect buttonRef={ownMenuButton}>
          <EditMenuItem post={post} onEdit={() => setEditing(true)} />
          <button type="button" onClick={() => setConfirming(true)} className={menuItemClass}>
            <Trash2 className="size-4" aria-hidden="true" /> Delete post
          </button>
        </OverflowMenu>
      )}
    </>
  )
  const deleteSheet = (
    <ConfirmSheet
      open={confirming}
      title="Delete post?"
      description="This will permanently remove your post from Splitpost. This action cannot be undone."
      confirmLabel="Delete post"
      busyLabel="Deleting…"
      onConfirm={remove}
      onClose={() => setConfirming(false)}
      returnFocus={ownMenuButton}
      testId="delete-post"
    />
  )
  const likeButton = (
    <button
      type="button"
      onClick={toggleLike}
      disabled={busy}
      aria-pressed={liked}
      title={liked ? 'Unlike' : 'Like'}
      className={clsx(actionClass, liked && 'text-danger')}
      data-testid="like-action"
    >
      <Heart className={clsx('size-5', liked && 'fill-current')} aria-hidden="true" />
      <span className="sr-only">{`${liked ? 'Unlike' : 'Like'}${likes > 0 ? ', ' : ''}`}</span>
      {likes > 0 && (
        <>
          <span className="tabular-nums">{likes}</span>
          <span className="sr-only">{likes === 1 ? ' like' : ' likes'}</span>
        </>
      )}
    </button>
  )
  const commentButton = (
    <button
      type="button"
      onClick={toggleComments}
      aria-expanded={commentsOpen}
      aria-haspopup={commentSheet ? 'dialog' : undefined}
      aria-controls={commentsOpen && !commentSheet ? commentsId : undefined}
      title="Comment"
      className={clsx(actionClass, commentsOpen && 'text-brand-600')}
      data-testid="comment-toggle"
    >
      <MessageSquare className="size-5" aria-hidden="true" />
      {comments > 0 ? (
        <>
          <span className="tabular-nums">{comments}</span>
          <span className="sr-only">{comments === 1 ? ' comment' : ' comments'}</span>
        </>
      ) : (
        <span className="sr-only">Comment</span>
      )}
    </button>
  )

  // React to this only where the repost menu would offer it (the switch on, the server allowing it, not your own).
  const takeAllowed = reactionsOn && reaction?.takeAllowed === true && !post.isMine
  // SP-PRODUCT-004 2.7 (creator_styling): the creator's own styling, if any, on top of the automatic format.
  const creatorStyle = usePostStyle(post.id, body, editorial)

  if (editorial) {
    const f = formatTextPost(body)
    const soft = f.kind !== 'statement'
    const cs = creatorStyle
    // Text in a segment, with the creator's emphasis when they chose some.
    const words = (text: string, from = 0) =>
      cs && cs.marks.length > 0 ? <StyledText text={text} offset={charOffset(body, text, from)} marks={cs.marks} /> : <LinkedText text={text} />
    const headlineAt = f.kind === 'headline' ? body.indexOf(f.headline) + f.headline.length : 0
    return (
      <div
        className={clsx('relative overflow-hidden rounded-card px-4 pb-3 pt-3.5 shadow-card', cs ? SURFACE[cs.background] : soft ? 'bg-surface-tint' : 'bg-card')}
        data-testid="post-editorial"
        data-format={f.kind}
        data-surface={cs ? cs.background : undefined}
        data-align={cs ? cs.align : undefined}
      >
        {!cs && f.kind === 'headline' && (
          <span aria-hidden="true" className="pointer-events-none absolute -right-14 -top-10 size-44 rounded-full bg-sp-secondary/25" />
        )}
        <article ref={watch} aria-label={`Post by ${post.author.displayName}`} data-testid="post" data-post-id={post.id} data-variant="editorial" className="relative">
          {repostLine}
          {post.suggestion && <SuggestionLine post={post} onFollowed={onFollowed} />}
          <header className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2.5">
            <MemberAvatarLink member={post.author} size={44} ring={post.authorInMyClique ? 'clique' : 'none'} />
            <div className="min-w-0">
              <p className="flex min-w-0 flex-wrap items-center gap-1.5 text-subhead font-extrabold leading-tight text-sp-ink [&>a]:font-extrabold">
                <MemberLink member={post.author} />
                {post.authorInMyClique && (
                  <Chip tone="clique" className="h-5 px-1.5">
                    Clique
                  </Chip>
                )}
              </p>
              <p className="truncate text-meta leading-normal text-sp-muted">
                {profilePath(post.author) && (
                  <>
                    <MemberUsername member={post.author} /> ·{' '}
                  </>
                )}
                <Link to={`/app/post/${post.id}`} state={linkState} className="hover:underline" data-testid="post-permalink">
                  <When iso={post.createdAt} />
                </Link>
                <PostMetaLine postId={post.id} hideTopic={tags.length > 0} />
              </p>
            </div>
            {menus('below')}
          </header>
          <div className={clsx('mt-4', cs?.align === 'center' && 'text-center')} data-testid="post-caption">
            {/* A seafoam accent, decoration only. */}
            <span aria-hidden="true" className={clsx('mb-3 flex items-center gap-2', cs?.align === 'center' && 'justify-center')}>
              {f.kind === 'statement' && <span className="size-4 rounded-full bg-[linear-gradient(90deg,var(--color-sp-secondary)_50%,var(--color-sp-secondary-text)_50%)]" />}
              <span className="h-1 w-14 rounded-full bg-sp-secondary" />
            </span>
            {f.kind === 'statement' && (
              <p
                className={clsx(
                  'whitespace-pre-wrap break-words font-display font-extrabold leading-[1.08] tracking-[-0.025em] text-pretty text-sp-ink',
                  f.size === 'xl' ? 'text-display' : 'text-title-lg',
                )}
              >
                {words(f.text)}
              </p>
            )}
            {f.kind === 'headline' && (
              <>
                <p className="whitespace-pre-wrap break-words font-display text-display font-extrabold leading-[1.05] tracking-[-0.03em] text-pretty text-brand-600">
                  {words(f.headline)}
                </p>
                <p className="mt-3 whitespace-pre-wrap break-words text-subhead leading-[1.6] text-pretty text-sp-ink">
                  {words(f.rest, headlineAt)}
                </p>
              </>
            )}
            {f.kind === 'reading' && (
              <p className="whitespace-pre-wrap break-words text-subhead leading-[1.6] text-pretty text-sp-ink">
                {words(f.text)}
              </p>
            )}
          </div>
          {tags.length > 0 && <PostTags tags={tags} className="mt-3" />}
          <footer className="-mx-2 mt-3 flex items-center justify-between gap-0.5" data-testid="post-actions">
            {likeButton}
            {commentButton}
            <RepostButton post={post} />
            <ShareAction post={post} />
            <SaveButton post={post} />
          </footer>
          {takeAllowed && (
            <Link to={takePath(post.id)} className={clsx(reactToThisClass(), 'mt-2')} data-testid="add-take">
              <Plus className="size-5" aria-hidden="true" /> React to this
            </Link>
          )}
          <LoyaltyCardLine post={post} />
          <PostReactionLines post={post} />
          {error !== null && (
            <div className="mt-2">
              <ErrorNote error={error} />
            </div>
          )}
          {commentsOpen && commentsView}
          {deleteSheet}
          {ownMenu && <EditPost post={{ ...post, body }} onEdited={setBody} open={editing} onOpenChange={setEditing} />}
        </article>
      </div>
    )
  }

  if (immersive) {
    const video = post.media?.kind === 'video'
    const byline = (
      <>
        <header className="flex min-w-0 items-center gap-2.5">
          <MemberAvatarLink member={post.author} size={44} ring={post.authorInMyClique ? 'clique' : 'surface'} />
          <div className="min-w-0">
            <p className="flex min-w-0 items-center gap-1.5 text-subhead font-extrabold leading-tight text-on-media [&_a]:text-on-media">
              <MemberLink member={post.author} />
              {post.authorInMyClique && (
                <Chip tone="clique" className="h-5 px-1.5">
                  Clique
                </Chip>
              )}
            </p>
            <p className="truncate text-meta leading-normal text-on-media-secondary [&_a]:text-on-media-secondary">
              {profilePath(post.author) && (
                <>
                  <MemberUsername member={post.author} /> ·{' '}
                </>
              )}
              <Link to={`/app/post/${post.id}`} state={linkState} className="hover:underline" data-testid="post-permalink">
                <When iso={post.createdAt} />
              </Link>
            </p>
          </div>
          <div className="pointer-events-auto ml-auto self-start" data-testid="immersive-menu">
            {menus('above')}
          </div>
        </header>
        {body !== '' && (
          <p className="mt-2 line-clamp-3 whitespace-pre-wrap break-words font-display text-title font-extrabold leading-[1.25] tracking-[-0.01em] text-on-media [&_a]:text-on-media [&_a]:underline" data-testid="post-caption">
            <LinkedText text={body} />
          </p>
        )}
      </>
    )
    return (
      <div className="-mx-3 overflow-hidden bg-surface-media text-on-media shadow-card sm:mx-0 sm:rounded-card" data-testid="post-immersive">
        <article ref={watch} aria-label={`Post by ${post.author.displayName}`} data-testid="post" data-post-id={post.id} data-variant="immersive" data-media={video ? 'video' : 'photo'}>
          {(repostLine || post.suggestion) && (
            <div className="px-4 pt-3" data-testid="immersive-context">
              {repostLine}
              {post.suggestion && <SuggestionLine post={post} onFollowed={onFollowed} />}
            </div>
          )}
          {video ? (
            // The player keeps its own controls, so the byline and caption sit just below it on the same media ground.
            <>
              <PostVideo post={post} bleed />
              <div className="px-4 pt-3">{byline}</div>
            </>
          ) : (
            <div className="relative">
              <PostPhoto post={post} bleed />
              <div aria-hidden="true" className="pointer-events-none absolute inset-0" data-testid="immersive-gradient" />
              <div className="pointer-events-none absolute inset-x-0 bottom-0 px-4 pb-3.5 [&_a]:pointer-events-auto">{byline}</div>
            </div>
          )}
          <div className="px-2 pb-3 pt-1">
            <footer className="flex items-center justify-between gap-0.5" data-testid="post-actions">
              {likeButton}
              {commentButton}
              <RepostButton post={post} />
              <ShareAction post={post} />
              <SaveButton post={post} />
            </footer>
            {takeAllowed && (
              <Link to={takePath(post.id)} className={clsx(reactToThisClass(true), 'mx-2 mt-2')} data-testid="add-take">
                <Plus className="size-5" aria-hidden="true" /> React to this
              </Link>
            )}
          </div>
          <div className="space-y-2 px-4 pb-3 empty:hidden" data-testid="immersive-below">
            {tags.length > 0 && <PostTags tags={tags} />}
            <LoyaltyCardLine post={post} />
            <PostReactionLines post={post} />
            {error !== null && <ErrorNote error={error} />}
            {commentsOpen && commentsView}
          </div>
          {deleteSheet}
          {ownMenu && <EditPost post={{ ...post, body }} onEdited={setBody} open={editing} onOpenChange={setEditing} />}
        </article>
      </div>
    )
  }

  return (
    <Card className="px-4 pb-1.5 pt-3.5">
      <article ref={watch} aria-label={`Post by ${post.author.displayName}`} data-testid="post" data-post-id={post.id}>
        {sharer &&
          (reposters ? (
            <SharedBy by={sharer} second={reposters[1]} others={Math.max(post.reposterCount ?? 0, reposters.length) - 1} />
          ) : (
            <SharedBy by={sharer} others={resurfaced.otherSharers ?? 0} />
          ))}
        {post.suggestion && <SuggestionLine post={post} onFollowed={onFollowed} />}
        <header className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2.5">
          {/* UX-08: the ring is the avatar's own (seafoam for the Clique), never a wrapper. */}
          <MemberAvatarLink member={post.author} ring={post.authorInMyClique ? 'clique' : 'none'} />
          <div className="min-w-0">
            <p className="flex min-w-0 flex-wrap items-center gap-1.5 text-body leading-normal [&>a]:font-[650] [&>span]:font-[650]">
              <MemberLink member={post.author} />
              {post.authorInMyClique && (
                <Chip tone="clique" className="h-5 px-1.5">
                  Clique
                </Chip>
              )}
            </p>
            <p className="truncate text-meta leading-normal text-sp-muted">
              {profilePath(post.author) && (
                <>
                  <MemberUsername member={post.author} /> ·{' '}
                </>
              )}
              {/* The time opens the post's own page (its link, full comments), as it did before the cards were redrawn. */}
              {linkToPost ? (
                <Link to={`/app/post/${post.id}`} state={linkState} className="hover:underline" data-testid="post-permalink">
                  <When iso={post.createdAt} />
                </Link>
              ) : (
                <When iso={post.createdAt} />
              )}
              <PostMetaLine postId={post.id} hideTopic={tags.length > 0} />
            </p>
          </div>
          {!post.isMine && (
            <OverflowMenu label={`More options for this post by ${post.author.displayName}`} className="-my-1 -mr-2" placement="below">
              {post.suggestion?.topic && onShowFewer && <ShowFewerItem topic={post.suggestion.topic} onDone={onShowFewer} />}
              <ReportButton target="post" targetId={post.id} name={post.author.displayName} className="h-10 w-full justify-start rounded-input" />
            </OverflowMenu>
          )}
          {ownMenu && (
            <OverflowMenu label="More options for your post" className="-my-1 -mr-2" placement="below" closeOnSelect buttonRef={ownMenuButton}>
              <EditMenuItem post={post} onEdit={() => setEditing(true)} />
              <button type="button" onClick={() => setConfirming(true)} className={menuItemClass}>
                <Trash2 className="size-4" aria-hidden="true" /> Delete post
              </button>
            </OverflowMenu>
          )}
        </header>
        {layout ? (
          <>
            {officialWelcome ? (
              <>
                <div className="-mx-4 mt-3">
                  <OfficialWelcomeBody body={post.body} postId={linkToPost ? post.id : undefined} />
                </div>
                <div className="mt-2.5 flex">
                  <PostViewsButton post={post} placement="panel" />
                </div>
              </>
            ) : post.media?.kind === 'photo' || post.media?.kind === 'video' ? (
              <>
                {post.media.kind === 'photo' ? (
                  <PostPhoto post={post} overlay={<PostViewsButton post={post} placement="media" />} />
                ) : (
                  <PostVideo post={post} overlay={<PostViewsButton post={post} placement="media" />} />
                )}
                {body !== '' && !editing && (
                  <p className="mt-2.5 whitespace-pre-wrap break-words text-body leading-[1.55] text-pretty text-sp-ink" data-testid="post-caption">
                    <LinkedText text={body} />
                  </p>
                )}
              </>
            ) : (
              !editing && (
                <div className="mt-3 flex flex-col gap-3 rounded-media border border-card-edge bg-surface-inset px-3.5 pb-3 pt-3.5" data-testid="post-text-panel">
                  {body !== '' && (
                    <p className="whitespace-pre-wrap break-words text-subhead leading-normal text-pretty text-sp-ink" data-testid="post-caption">
                      <LinkedText text={body} />
                    </p>
                  )}
                  <PostViewsButton post={post} placement="panel" />
                </div>
              )
            )}
            {ownMenu && <EditPost post={{ ...post, body }} onEdited={setBody} open={editing} onOpenChange={setEditing} />}
            <PostTags tags={tags} className="mt-2.5" />
          </>
        ) : (
          <>
            {officialWelcome ? (
              <div className="-mx-4 mt-3">
                <OfficialWelcomeBody body={post.body} postId={linkToPost ? post.id : undefined} />
              </div>
            ) : (
              body !== '' &&
              !editing && (
                <p className="mt-2.5 whitespace-pre-wrap break-words text-body leading-[1.55] text-pretty text-sp-ink">
                  <LinkedText text={body} />
                </p>
              )
            )}
            {ownMenu && <EditPost post={{ ...post, body }} onEdited={setBody} open={editing} onOpenChange={setEditing} />}
            {post.media?.kind === 'photo' && <PostPhoto post={post} />}
            {post.media?.kind === 'video' && <PostVideo post={post} />}
          </>
        )}
        {/* L2: the server's loyalty answer for this post, once it has one (09a, 09c, 09d). */}
        <LoyaltyCardLine post={post} />
        {/* SP-PRODUCT-003 Package C: a take's original and its creator; any post's take count. */}
        <PostReactionLines post={post} />
        {/* SP-PRODUCT-004: the confirmation opens in view (sheet or centred dialog), however long the post. */}
        <ConfirmSheet
          open={confirming}
          title="Delete post?"
          description="This will permanently remove your post from Splitpost. This action cannot be undone."
          confirmLabel="Delete post"
          busyLabel="Deleting…"
          onConfirm={remove}
          onClose={() => setConfirming(false)}
          returnFocus={ownMenuButton}
          testId="delete-post"
        />
        <footer className="-mx-2 mt-2 flex items-center gap-0.5" data-testid="post-actions">
          {/* Like: unchanged in behaviour (it earns nothing). Named "Like, 3 likes" from the visible count plus screen-reader text (WCAG 2.5.3). */}
          <button
            type="button"
            onClick={toggleLike}
            disabled={busy}
            aria-pressed={liked}
            title={liked ? 'Unlike' : 'Like'}
            className={clsx(actionClass, liked && 'text-danger')}
            data-testid="like-action"
          >
            <Heart className={clsx('size-5', liked && 'fill-current')} aria-hidden="true" />
            <span className="sr-only">{`${liked ? 'Unlike' : 'Like'}${likes > 0 ? ', ' : ''}`}</span>
            {likes > 0 && (
              <>
                <span className="tabular-nums">{likes}</span>
                <span className="sr-only">{likes === 1 ? ' like' : ' likes'}</span>
              </>
            )}
          </button>
          {linkToPost ? (
            <button
              type="button"
              onClick={toggleComments}
              aria-expanded={commentsOpen}
              aria-haspopup={commentSheet ? 'dialog' : undefined}
              aria-controls={commentsOpen && !commentSheet ? commentsId : undefined}
              title="Comment"
              className={clsx(actionClass, commentsOpen && 'text-brand-600')}
              data-testid="comment-toggle"
            >
              <MessageSquare className="size-5" aria-hidden="true" />
              {/* Named "2 comments" (or "Comment") from what is visible (WCAG 2.5.3). */}
              {comments > 0 ? (
                <>
                  <span className="tabular-nums">{comments}</span>
                  <span className="sr-only">{comments === 1 ? ' comment' : ' comments'}</span>
                </>
              ) : (
                <span className="sr-only">Comment</span>
              )}
            </button>
          ) : (
            // The post's own page: the comments are below, so the count is a label, not a button.
            <span className={clsx(actionClass, 'cursor-default hover:bg-transparent')} data-testid="comment-count">
              <MessageSquare className="size-5" aria-hidden="true" />
              <span className="tabular-nums">{comments}</span>
              <span className="sr-only">{comments === 1 ? ' comment' : ' comments'}</span>
            </span>
          )}
          <RepostButton post={post} />
          <ShareAction post={post} />
          <SaveButton post={post} />
          {/* With ux13_post_layout on, the eye is on the media (or the text panel), never twice. */}
          {!layout && <PostViewsButton post={post} />}
        </footer>
        {/* SP-PRODUCT-004A: React to this, a full-width action of its own below the row (never one of Like, Comment,
            Repost or Share), on the same terms as the repost menu's item. */}
        {takeAllowed && (
          <Link to={takePath(post.id)} className={clsx(reactToThisClass(), 'mb-2 mt-1')} data-testid="add-take">
            <Plus className="size-5" aria-hidden="true" /> React to this
          </Link>
        )}
        {error !== null && (
          <div className="mt-2">
            <ErrorNote error={error} />
          </div>
        )}
        {linkToPost && commentsOpen && commentsView}
      </article>
    </Card>
  )
}

/**
 * SP-PRODUCT-004A: React to this, one look on every card. On text and standard cards a full-width cobalt fill with
 * white text (and the lifted cobalt edge, which keeps 3:1 against navy in dark); on immersive photo and video cards
 * white-outlined on the media ground.
 */
export function reactToThisClass(onMedia = false): string {
  return onMedia
    ? 'flex h-12 items-center justify-center gap-2 rounded-full border-2 border-on-media bg-on-media/5 text-subhead font-bold text-on-media transition-colors hover:bg-on-media/10 focus-visible:outline-on-media'
    : 'flex h-12 w-full items-center justify-center gap-2 rounded-full border border-accent-edge bg-accent text-subhead font-bold text-on-accent transition-colors hover:bg-brand-500'
}

/**
 * The preview size (SP-UX-002 v1.3 S2; approved baseline Post.dc.html,
 * variant "preview"): for Discover's horizontal rows. A 200px picture, video
 * poster or text panel with the eye at its bottom left, then the author's
 * picture and name, two lines of caption and the first topic. One link, the
 * whole card, opens the post; nothing on it is a separate control, so it is
 * never counted as a view and never likes, saves or shares anything.
 */
function PostPreview({ post, linkState }: { post: Post; linkState?: unknown }) {
  const tags = usePostTopics(post.id, true)
  const kind = post.media?.kind
  const first = tags[0]?.label
  return (
    <article
      aria-label={`Post by ${post.author.displayName}`}
      className="relative w-full overflow-hidden rounded-card border border-card-edge bg-card shadow-card"
      data-testid="post-preview"
    >
      {kind === 'photo' || kind === 'video' ? (
        <div className="relative h-[200px] overflow-hidden bg-ink-100" data-testid="preview-media">
          {kind === 'photo' ? <PhotoThumb post={post} /> : <VideoThumb post={post} />}
          <div className="absolute bottom-2 left-2">
            <PostViewsButton post={post} placement="preview" />
          </div>
        </div>
      ) : (
        <div className="relative h-[200px] overflow-hidden bg-paper px-3.5 pb-11 pt-3.5" data-testid="preview-media">
          <span className="line-clamp-6 whitespace-pre-line break-words text-body leading-[1.45] text-sp-ink">{post.body}</span>
          <div className="absolute bottom-2 left-2">
            <PostViewsButton post={post} placement="preview-text" />
          </div>
        </div>
      )}
      {/* FA-02 (founder acceptance, Dec 10): every preview the same size, text, photo or video, with or without a caption
          or a topic. Each line keeps its place: the author, two lines of caption (empty for a text post, whose words are
          above) and the first topic. */}
      <div className="flex flex-col gap-1.5 px-3 pb-3 pt-2.5" data-testid="preview-footer">
        <div className="flex h-7 min-w-0 items-center gap-2">
          <MemberAvatar member={post.author} size={28} />
          <span className="min-w-0 truncate text-meta font-[650] text-sp-ink">{post.author.displayName}</span>
        </div>
        <span className="line-clamp-2 h-9 break-words text-meta leading-[1.4] text-ink-700" data-testid="preview-caption">
          {kind ? post.body : ''}
        </span>
        <span className="h-[18px] truncate text-caption font-semibold leading-[18px] text-sp-secondary-text" data-testid="preview-topic">
          {first ?? ''}
        </span>
      </div>
      <Link
        to={`/app/post/${post.id}`}
        state={linkState}
        aria-label={`Open post by ${post.author.displayName}`}
        className="absolute inset-0 rounded-card focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500"
        data-testid="post-preview-link"
      />
    </article>
  )
}

const menuItemClass = 'flex h-10 w-full items-center gap-2 rounded-input px-3 text-left text-sm font-semibold text-ink-800 hover:bg-ink-100'

/** "Edit post" in the own-post menu, only where posts can be edited (the content migration). */
function EditMenuItem({ post, onEdit }: { post: Post; onEdit: () => void }) {
  const { meta, available } = usePostMeta(post.id)
  if (!available || !meta) return null
  return (
    <button type="button" onClick={onEdit} className={menuItemClass}>
      <Pencil className="size-4" aria-hidden="true" /> Edit post
    </button>
  )
}

/**
 * Who shared a post into Home, apart from its original author (who stays in
 * the card's byline), on one line: "[Name] reposted", "[Name] and [Name]
 * reposted" when exactly two people the member follows reposted it, or
 * "[Name] and 2 others reposted" (UX-04, UX-40). Each named reposter links to
 * their own profile; one the app can't link to is never named.
 */
function SharedBy({ by, second, others }: { by: MemberSummary; second?: MemberSummary; others: number }) {
  const named = others === 1 && second && profilePath(second) ? second : null
  const rest = named ? null : others > 0 ? ` and ${others} ${others === 1 ? 'other' : 'others'}` : ''
  return (
    <p className="mb-2.5 flex min-w-0 items-center gap-1.5 text-meta font-medium text-sp-muted" data-testid="reposted-by">
      <Repeat2 className="size-[15px] shrink-0" aria-hidden="true" />
      {profilePath(by) ? (
        <span className="min-w-0 truncate">
          <MemberLink member={by} className="text-meta font-bold text-sp-muted" />
          {named ? (
            <>
              {' and '}
              <MemberLink member={named} className="text-meta font-bold text-sp-muted" />
            </>
          ) : (
            rest
          )}{' '}
          reposted
        </span>
      ) : (
        <span>Reposted</span>
      )}
    </p>
  )
}

/** "···": less frequent actions (report, edit, delete), out of the way until needed. */
export function OverflowMenu({
  label,
  children,
  className,
  placement = 'above',
  closeOnSelect = false,
  buttonRef,
}: {
  label: string
  children: React.ReactNode
  className?: string
  /** The menu's own button, for a confirmation opened from the menu to return focus to (SP-PRODUCT-004). */
  buttonRef?: React.RefObject<HTMLButtonElement | null>
  /** above: opens upward (a footer); below: opens downward (beside a byline). */
  placement?: 'above' | 'below'
  /** Close after choosing an item (items that only change the page; not ones that open their own dialog). */
  closeOnSelect?: boolean
}) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent | KeyboardEvent) => {
      // A sheet opened from the menu is drawn in its own layer: a tap or Escape there is the sheet's, not an outside one.
      if (isInSheet(e.target)) return
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !ref.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', close)
    return () => {
      document.removeEventListener('mousedown', close)
      document.removeEventListener('keydown', close)
    }
  }, [open])
  return (
    <div ref={ref} className={clsx('relative', className)}>
      <button
        ref={buttonRef}
        type="button"
        aria-expanded={open}
        aria-label={label}
        onClick={() => setOpen((o) => !o)}
        className="inline-flex size-10 items-center justify-center rounded-full text-ink-500 transition-colors duration-150 ease-out hover:bg-ink-100 hover:text-ink-900"
      >
        <MoreHorizontal className="size-5" aria-hidden="true" />
      </button>
      {open && (
        <div
          onClick={closeOnSelect ? (e) => void ((e.target as HTMLElement).closest('button') && setOpen(false)) : undefined}
          className={clsx(
            'absolute right-0 z-20 flex min-w-44 flex-col items-stretch gap-0.5 rounded-media bg-surface-elevated p-1.5 text-left shadow-sheet ring-1 ring-border motion-safe:animate-fade',
            placement === 'above' ? 'bottom-full mb-1' : 'top-full mt-1',
          )}
        >
          {children}
        </div>
      )}
    </div>
  )
}

/** A text box with a character count, for posts and comments (no count for inline replies, UX-07). */
export function TextComposer({
  label,
  placeholder,
  max,
  submitLabel,
  onSubmit,
  rows = 3,
  counter = true,
  autoFocus = false,
  variant = 'default',
}: {
  label: string
  placeholder: string
  max: number
  submitLabel: string
  /** requestId stays the same for the same text until it succeeds, so a retry is stored once. */
  onSubmit: (text: string, requestId: string) => Promise<void>
  rows?: number
  /** False: no visible count (UX-07); only a plain note if the text is too long. */
  counter?: boolean
  autoFocus?: boolean
  /** inline: the preview's .composer under a card (14px, radius 14, a 64px box). */
  variant?: 'default' | 'inline'
}) {
  const id = useId()
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  // `busy` only changes on the next render, so two submits in the same tick
  // (a double click, Enter plus click) would both see false. The ref doesn't wait.
  const sending = useRef(false)
  // One request id per text: reused if the person retries the same text after
  // an error (the first attempt may have been stored), new once the text
  // changes or the send succeeds.
  const request = useRef<{ text: string; id: string } | null>(null)
  const [error, setError] = useState<unknown>(null)
  const length = [...text.trim()].length
  const over = length > max
  // SP-PRODUCT-004 B1 (mentions): suggestions for the handle being written, while the switch is on.
  const mentionsOn = useFeaturesState()?.mentions === true
  const box = useRef<HTMLTextAreaElement>(null)
  const [caret, setCaret] = useState<number | null>(null)
  const typing = mentionsOn && !busy ? activeMention(text, caret ?? text.length) : null
  function chooseMention(username: string) {
    const next = insertMention(text, caret ?? text.length, username)
    if (!next) return
    setText(next.text)
    setCaret(next.caret)
    requestAnimationFrame(() => {
      box.current?.focus()
      box.current?.setSelectionRange?.(next.caret, next.caret)
    })
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (sending.current || length === 0 || over) return
    sending.current = true
    setBusy(true)
    setError(null)
    if (!request.current || request.current.text !== text) request.current = { text, id: newRequestId() }
    try {
      await onSubmit(text, request.current.id)
      request.current = null
      setText('')
    } catch (err) {
      setError(err)
    } finally {
      sending.current = false
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} className={variant === 'inline' ? 'grid gap-1.5' : 'space-y-2'}>
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <textarea
        ref={box}
        id={id}
        value={text}
        onChange={(e) => {
          setText(e.target.value)
          setCaret(e.target.selectionStart)
        }}
        onSelect={(e) => setCaret(e.currentTarget.selectionStart)}
        rows={rows}
        placeholder={placeholder}
        autoFocus={autoFocus}
        className={clsx(
          'block w-full bg-white text-ink-900 outline-none transition placeholder:text-ink-400 focus:border-brand-500 focus:ring-2 focus:ring-brand-200',
          variant === 'inline'
            ? 'min-h-16 resize-none rounded-[14px] border border-hairline px-3 py-2.5 text-sm'
            : 'resize-y rounded-2xl border border-ink-200 px-4 py-3 text-body leading-relaxed',
        )}
      />
      {typing !== null && <MentionSuggestions query={typing} onChoose={chooseMention} />}
      <div className={clsx('flex items-center justify-between', variant === 'inline' ? 'gap-2' : 'gap-3')}>
        {counter ? (
          <span className={clsx('text-meta tabular-nums', over ? 'font-semibold text-danger' : 'text-ink-500')} aria-live="polite">
            {length}/{max}
          </span>
        ) : (
          <span className="text-meta font-semibold text-danger" aria-live="polite">
            {over ? `That's longer than ${max.toLocaleString('en-US')} characters. Shorten it to send.` : ''}
          </span>
        )}
        <button type="submit" disabled={busy || length === 0 || over} className={buttonClass('primary', variant === 'inline' ? 'md' : 'sm')}>
          {busy ? 'Sending…' : submitLabel}
        </button>
      </div>
      {error !== null && <ErrorNote error={error} />}
    </form>
  )
}

/**
 * Follow and Clique buttons for one creator. Following never adds someone to
 * the Clique: that's a separate, deliberate choice, and only for people you
 * follow. Removing from the Clique never unfollows. When the Clique is full,
 * it links to the Clique page to choose who to replace.
 *
 * Right after a follow, a short confirmation offers the next steps: add them to
 * your Clique, or see their posts (postsHref). While it shows, its "Add to
 * Clique" replaces the one in the button row, so there is only ever one.
 */
export function RelationshipButtons({
  member,
  onChange,
  size = 'sm',
  postsHref,
  source = 'other',
  compact = false,
  cliqueTone = 'apricot',
}: {
  member: { id: string; displayName: string; followedByMe: boolean; inMyClique: boolean }
  /** Called after a change succeeds, with the new state (lists may refresh, or keep it locally). */
  onChange: (next: { followedByMe: boolean; inMyClique: boolean }) => void | Promise<void>
  size?: 'sm' | 'md'
  /** Where "See their posts" goes: a route (`/app/u/name#posts`) or an in-page anchor (`#posts`). Omit to hide it. */
  postsHref?: string
  /** Where a follow from here starts (recorded with the follow; never a stage). */
  source?: FollowSource
  /** One small button for a recommendation row: Follow, then Join Clique, then In your Clique. */
  compact?: boolean
  /** Join Clique's colour: the Clique's apricot (default), or seafoam with cobalt text on a profile (founder directive A, D). */
  cliqueTone?: 'apricot' | 'seafoam'
}) {
  const api = useAppApi()
  const progressed = useProgressFeedback()
  // With the goals on, the progress message after joining a Clique says it; no second message here.
  const shared = useProgressContext()?.progress
  const goalsOn = shared?.enabled === true && shared.consumer.status === 'in_progress'
  // The state this control shows. It follows the member it is given, but a
  // successful change updates it at once, so a list that refreshes (or drops
  // the person, as suggestions do once you follow them) can't make it stale.
  const [state, setState] = useState({ followedByMe: member.followedByMe, inMyClique: member.inMyClique })
  useEffect(() => {
    setState({ followedByMe: member.followedByMe, inMyClique: member.inMyClique })
  }, [member.id, member.followedByMe, member.inMyClique])
  const [busy, setBusy] = useState(false)
  // A second tap while a request is still running is ignored, even in the same instant.
  const inFlight = useRef(false)
  // SP-PRODUCT-004: removing someone from the Clique is confirmed in view.
  const [confirmClique, setConfirmClique] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const [justFollowed, setJustFollowed] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const name = member.displayName
  // The official Splitpost account (server designation, officialContext): Follow or Unfollow only.
  // It can't be in a Clique; the server refuses it too (ops.official_not_a_creator).
  const official = useIsOfficial(member.id)

  async function run(action: () => Promise<void>, next: { followedByMe: boolean; inMyClique: boolean }, message: string | null, followed = false) {
    if (inFlight.current) return
    inFlight.current = true
    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      await action()
      setState(next)
      setJustFollowed(followed)
      setNotice(message)
      try {
        await onChange(next)
      } catch {
        // The change itself succeeded; a failed refresh shouldn't undo what is shown.
      }
    } catch (e) {
      setError(e)
    } finally {
      inFlight.current = false
      setBusy(false)
    }
  }

  // SP-PRODUCT-004: a full Clique (the database's clique_full) opens the replacement sheet instead of an error.
  const [replacing, setReplacing] = useState(false)
  const addToClique = (className: string) => official ? null : (
    <button
      type="button"
      disabled={busy}
      onClick={() =>
        run(
          async () => {
            try {
              await api.cliqueAdd(member.id)
            } catch (e) {
              if (isCliqueFull(e)) setReplacing(true)
              throw e
            }
            // Server-confirmed goal progress, when the goals are on; otherwise the plain confirmation below.
            void progressed('clique_creators', 'Added to your Clique')
          },
          { followedByMe: true, inMyClique: true },
          goalsOn ? null : 'Added to your Clique!',
        )
      }
      className={className}
    >
      <Sparkles className="h-4 w-4" aria-hidden="true" /> Join Clique<span className="sr-only">{` (${name})`}</span>
    </button>
  )
  const prompt = justFollowed && state.followedByMe && !state.inMyClique && !compact && !official

  const removeSheet = (
    <ConfirmSheet
      open={confirmClique}
      title={`Remove ${name} from your Clique?`}
      description={`You'll still follow ${name}. You can add them back at any time.`}
      confirmLabel="Remove from Clique"
      busyLabel="Removing…"
      onConfirm={() => run(() => api.cliqueRemove(member.id), { followedByMe: true, inMyClique: false }, `Removed from your Clique. You still follow ${name}.`)}
      onClose={() => setConfirmClique(false)}
      testId="remove-clique"
    />
  )
  const replaceSheet = replacing ? (
    <ReplaceSheet
      adding={member}
      onClose={() => setReplacing(false)}
      onReplaced={async (out, from) => {
        setError(null)
        setState({ followedByMe: true, inMyClique: true })
        setNotice(
          `Added to your Clique in place of ${out.displayName}, who you still follow.` +
            (from ? ` ${name} can start earning Connection Points when your next Clique slot opens on ${from}.` : ''),
        )
        try {
          await onChange({ followedByMe: true, inMyClique: true })
        } catch {
          // The replacement succeeded; a failed refresh shouldn't undo what is shown.
        }
      }}
    />
  ) : null
  if (compact)
    return (
      <div className="shrink-0 text-right">
        {!state.followedByMe ? (
          <button
            type="button"
            disabled={busy}
            onClick={() => run(() => api.follow(member.id, source), { followedByMe: true, inMyClique: false }, `You're following ${name}.`, true)}
            className={buttonClass('primary', 'sm')}
          >
            Follow<span className="sr-only">{` ${name}`}</span>
          </button>
        ) : official ? (
          <button
            type="button"
            disabled={busy}
            onClick={() => run(() => api.unfollow(member.id), { followedByMe: false, inMyClique: false }, `You unfollowed ${name}.`)}
            className={buttonClass('secondary', 'sm')}
          >
            <Check className="h-4 w-4" aria-hidden="true" /> Following<span className="sr-only">{` (${name}, tap to unfollow)`}</span>
          </button>
        ) : state.inMyClique ? (
          <button
            type="button"
            disabled={busy}
            onClick={() => setConfirmClique(true)}
            className={clsx(buttonClass('secondary', 'sm'), 'bg-spark-100 text-spark-700 ring-sp-accent hover:bg-spark-200')}
          >
            <Check className="h-4 w-4" aria-hidden="true" /> In Clique<span className="sr-only">{` (${name}, tap to remove)`}</span>
          </button>
        ) : (
          addToClique(clsx(buttonClass('secondary', 'sm'), 'bg-sp-accent text-on-accent-2 ring-0 hover:bg-sp-accent'))
        )}
        <p className="sr-only" aria-live="polite" data-testid="relationship-notice">
          {notice}
        </p>
        {error !== null && <p className="mt-1 max-w-40 text-caption text-danger">{messageFor(error)}</p>}
        {removeSheet}
        {replaceSheet}
      </div>
    )

  return (
    <div className="space-y-2">
      {removeSheet}
      {replaceSheet}
      <div className="flex flex-wrap items-center gap-2">
        {state.followedByMe ? (
          <button
            type="button"
            disabled={busy}
            onClick={() => run(() => api.unfollow(member.id), { followedByMe: false, inMyClique: false }, `You unfollowed ${name}.`)}
            className={buttonClass('primary', size)}
          >
            <Check className="h-4 w-4" aria-hidden="true" /> Following<span className="sr-only">{` (${name}, tap to unfollow)`}</span>
          </button>
        ) : (
          <button
            type="button"
            disabled={busy}
            onClick={() => run(() => api.follow(member.id, source), { followedByMe: true, inMyClique: false }, null, true)}
            className={buttonClass('primary', size)}
          >
            Follow<span className="sr-only">{` ${name}`}</span>
          </button>
        )}
        {state.followedByMe &&
          (state.inMyClique ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => setConfirmClique(true)}
              className={clsx(buttonClass('secondary', size), 'bg-spark-100 text-spark-700 ring-sp-accent hover:bg-spark-200')}
            >
              <Check className="h-4 w-4" aria-hidden="true" /> In your Clique<span className="sr-only">{` (${name}, tap to remove)`}</span>
            </button>
          ) : (
            // Approved design: Join Clique in the Clique's apricot; on a profile, seafoam with cobalt text.
            !prompt &&
            addToClique(
              cliqueTone === 'seafoam'
                ? clsx(buttonClass('secondary', size), 'border-0 bg-sp-secondary text-accent hover:bg-sp-secondary hover:brightness-95')
                : clsx(buttonClass('secondary', size), 'bg-sp-accent text-on-accent-2 ring-0 hover:bg-sp-accent'),
            )
          ))}
        {busy && (
          <span className="text-sm text-ink-500" aria-hidden="true">
            Saving…
          </span>
        )}
      </div>
      {/* Success and error messages are announced to screen readers. */}
      <div aria-live="polite">
        {notice && (
          <p data-testid="relationship-notice" className="flex items-start gap-2 rounded-2xl bg-brand-50 px-4 py-2.5 text-sm font-semibold text-brand-900 ring-1 ring-brand-100">
            <Check className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{notice}</span>
          </p>
        )}
        {prompt && (
          <div data-testid="follow-confirmation" className="rounded-2xl bg-brand-50 px-4 py-3 text-sm text-brand-900 ring-1 ring-brand-100">
            <p className="flex items-start gap-2">
              <Check className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                You're following <strong>{name}</strong>. Their new posts will appear on Home, newest first. Join their Clique to keep them close.
              </span>
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              {addToClique(buttonClass('primary', 'sm'))}
              {postsHref &&
                (postsHref.startsWith('#') ? (
                  <a href={postsHref} className={buttonClass('secondary', 'sm')}>
                    See their posts
                  </a>
                ) : (
                  <Link to={postsHref} className={buttonClass('secondary', 'sm')}>
                    See their posts
                  </Link>
                ))}
              <button type="button" onClick={() => setJustFollowed(false)} className={buttonClass('ghost', 'sm')}>
                Not now
              </button>
            </div>
          </div>
        )}
      </div>
      {error !== null && <ErrorNote error={error} />}
    </div>
  )
}

export { LIMITS }

/**
 * Loads data for a page, with loading and error states and a reload function.
 * SP-UX-002 v1.3 S3: with `options.cacheKey` (src/app/loadCache.ts) the last
 * answer for that key is shown at once and refreshed; `cache: false` bypasses
 * the cache. Without options it behaves exactly as before.
 */
export function useLoad<T>(load: () => Promise<T>, deps: unknown[], options?: LoadCacheOptions) {
  const scope = useMaybeAppApi()
  const key = cacheKeyOf(options)
  const keyRef = useRef(key)
  keyRef.current = key
  const [data, setState] = useState<T | undefined>(() => readLoadCache<T>(scope, key)?.value)
  const [error, setError] = useState<unknown>(null)
  const [loading, setLoading] = useState(() => readLoadCache(scope, key) === undefined)
  // Changes made by the page (a post removed, say) are kept with the cached answer too.
  const setData = useCallback(
    (next: SetStateAction<T | undefined>) =>
      setState((prev) => {
        const v = typeof next === 'function' ? (next as (p: T | undefined) => T | undefined)(prev) : next
        if (keyRef.current && v !== undefined) writeLoadCache(scope, keyRef.current, v)
        return v
      }),
    [scope],
  )
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const run = useCallback(load, deps)
  // Only the newest request may answer: when the inputs change while an earlier request is still out (Home asks once
  // before the switches are known and again after), a slower earlier answer must never replace the newer one.
  const latest = useRef(0)
  const reload = useCallback(async () => {
    const k = keyRef.current
    const ticket = ++latest.current
    try {
      const d = await run()
      if (ticket !== latest.current) return
      setState(d)
      setError(null)
      if (k) writeLoadCache(scope, k, d)
    } catch (e) {
      if (ticket !== latest.current) return
      setError(e)
    } finally {
      if (ticket === latest.current) setLoading(false)
    }
  }, [run, scope])
  useEffect(() => {
    const hit = readLoadCache<T>(scope, keyRef.current)
    if (hit) {
      setState(hit.value)
      setLoading(false)
    } else setLoading(true)
    void reload()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reload])
  return { data, setData, error, loading, reload }
}
