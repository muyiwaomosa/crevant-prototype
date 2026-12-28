import { useContext, useRef, useState, type ReactNode, type Ref, type TouchEvent } from 'react'
import { Link } from 'react-router-dom'
import type { Post, PostReaction } from '../api'
import { useMaybeMyProfile } from '../AppApiContext'
import { MemberAvatar, MemberLink, PostItem } from '../components'
import { TakeCommentLine } from '../conversations'
import { originalNoun } from '../reactionChooser'
import { ReactionPostView } from '../reactionCard'
import { usePermanenceDisplay } from '../reactionPermanence'
import { usePostReaction } from '../reactions'
import { V8HomeReact } from './HomeCard'
import { V8ReactionFaces } from './HomeReactions'
import { V8Icon, firstOf, useV8Skin } from './homeShared'
import { ReactionGroupContext, useFoldedInto, type ReactionGroup } from './homeFold'
import { personStyle } from './person'
import { postLook } from './postLook'
import { ReactionThumbArt, thumbFromTake, useTakeClip } from './reactionThumb'
import './feed.css'

/**
 * Home (design_v3), a reaction post as the "corner frame" (founder approved, Dec 28, 2026): the reaction large, the
 * original in the cut out corner with "Reacting to Marcus's video" beside it, then the same action row and caption as
 * every other post. Nobody and nothing shows twice. The picture opens the reaction's own page, where both play together
 * (reactionCinema.tsx); the words beside the corner open the original.
 *
 * Several reactions to one video whose original is not in the feed share one card (homeFold.tsx): a swipe, or the
 * arrows, moves between them, each with its own likes, comments and caption.
 *
 * A reaction whose original is no longer live keeps the app's own presentation (ReactionPostView), which explains it.
 */

type Props = {
  post: Post
  reaction: PostReaction
  body: string
  editing: boolean
  watch: Ref<HTMLElement>
  /** More, with Repost and Save. */
  menu: ReactNode
  /** More as every other card has it, for the app's own presentation. */
  plainMenu: ReactNode
  when: ReactNode
  views?: ReactNode
  inClique?: boolean
  /** The card's own Like, Comment and Share buttons (FullPost). */
  like: ReactNode
  comment: ReactNode
  repost: ReactNode
  save: ReactNode
  share: ReactNode
  takeAllowed: boolean
  /** Reacting is open here at all (the switch and video posts): the pill then reacts to the original. */
  reactionsOpen: boolean
  identityOn: boolean
  onReactUse?: () => void
  above?: ReactNode
  below?: ReactNode
  /** The feed's own: any reaction sharing this card is one of its posts, so your own keeps Edit and Delete. */
  onDeleted?: (id: string) => void
}

const SWIPE = 48

export function V8HomeReactionCard(props: Props) {
  const inGroup = useContext(ReactionGroupContext)
  const siblings = useFoldedInto(props.post.id)
  const [at, setAt] = useState(0)
  if (inGroup || siblings.length === 0) return <Card {...props} group={inGroup} />
  const all = [props.post, ...siblings]
  const shown = Math.min(at, all.length - 1)
  const group: ReactionGroup = { count: all.length, at: shown, go: (to) => setAt(Math.max(0, Math.min(all.length - 1, to))), names: all.map((p) => p.author.displayName) }
  if (shown === 0) return <Card {...props} group={group} />
  return (
    <ReactionGroupContext.Provider value={group}>
      <PostItem key={all[shown].id} post={all[shown]} onDeleted={props.onDeleted} />
    </ReactionGroupContext.Provider>
  )
}

function Card({ post, reaction, body, editing, watch, menu, plainMenu, when, views, inClique, like, comment, repost, save, share, takeAllowed, reactionsOpen, identityOn, onReactUse, above, below, group }: Props & { group: ReactionGroup | null }) {
  const skin = useV8Skin()
  const me = useMaybeMyProfile()?.profile.id
  const perm = usePermanenceDisplay(reaction)
  const info = usePostReaction(post.id)
  const takes = info?.takes ?? 0
  const start = useRef<{ x: number; y: number } | null>(null)
  const swiped = useRef(false)
  const original = perm ? null : reaction.original
  const creator = original?.author ?? null
  const name = post.author.displayName
  const noun = originalNoun(original?.media ?? null)
  const words = body.trim()
  const frame = !!original && !editing
  const thumb = thumbFromTake(post, reaction)
  // No media and no clips: the reaction is its words, shown on the picture's place (never twice).
  const written = useTakeClip(thumb) === null && !thumb.own
  // A reaction can't be reacted to: the pill answers the original instead, as everyone else did.
  const onOriginal = usePostReaction(original?.id ?? post.id)
  const reactTo = takeAllowed ? post : original && reactionsOpen && onOriginal?.takeAllowed === true && creator?.id !== me ? original : null
  const swipe = group
    ? {
        onTouchStart: (e: TouchEvent) => {
          start.current = e.touches.length === 1 ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null
          swiped.current = false
        },
        onTouchEnd: (e: TouchEvent) => {
          const s = start.current
          const t = e.changedTouches[0]
          start.current = null
          if (!s || !t) return
          const dx = t.clientX - s.x
          if (Math.abs(dx) < SWIPE || Math.abs(dx) < Math.abs(t.clientY - s.y)) return
          swiped.current = true
          group.go(group.at + (dx < 0 ? 1 : -1))
        },
      }
    : null
  return (
    <div className="v8f-post v8f-rxpost" data-testid="post-flat" data-design="v8" data-look={postLook()} style={personStyle(post.author.id)}>
      <article ref={watch} aria-label={`Post by ${name}`} className="v8f-card" data-testid="post" data-post-id={post.id} data-variant="reaction" data-v8="home" data-skin={skin} data-frame={frame ? '' : undefined}>
        {above && <div className="v8f-above">{above}</div>}
        {frame && creator ? (
          <div className="v8f-cf" data-testid="v8-corner-frame" data-written={written ? '' : undefined} data-no-swipe={group ? '' : undefined} {...swipe}>
            <ReactionThumbArt d={thumb} size="home">
              <span className="v8f-cf-shade" />
            </ReactionThumbArt>
            <Link
              to={`/app/post/${post.id}`}
              state={{ play: true }}
              className="v8f-cf-open"
              aria-label={`${written ? 'Open' : 'Watch'} ${name}’s reaction to ${creator.displayName}’s ${noun}`}
              onClick={(e) => {
                if (swiped.current) e.preventDefault()
                swiped.current = false
              }}
              data-testid="v8-reaction-open"
            >
              {!written && (
                <span className="v8f-cf-play" aria-hidden="true">
                  <V8Icon name="play" size={24} />
                </span>
              )}
            </Link>
            <div className="v8f-cf-who">
              <span aria-hidden="true" className="v8f-face">
                <MemberAvatar member={post.author} size={38} ring="none" />
              </span>
              <p>
              <b>
                <MemberLink member={post.author} />
              </b>
              <small>Reacted {when}</small>
              </p>
            </div>
            <span className="v8f-more v8f-cf-more">{menu}</span>
            <Link to={`/app/post/${original!.id}`} className="v8f-cf-to" data-testid="v8-reacting-to">
              <small>Reacting to</small>
              <b>
                {firstOf(creator.displayName)}’s {noun}
              </b>
            </Link>
            {group && group.count > 1 && <GroupBar group={group} />}
          </div>
        ) : (
          <div className="v8f-rxview" data-testid="v8-reaction-view">
            <ReactionPostView post={post} reaction={reaction} body={body} editing={editing} menu={plainMenu} when={when} views={views} inClique={inClique} />
          </div>
        )}
        {takes > 0 && <V8ReactionFaces post={post} count={takes} />}
        <div className="v8f-acts" data-testid="post-actions">
          {like}
          {comment}
          {repost}
          {save}
          {share}
          {reactTo && <V8HomeReact post={reactTo} identityOn={identityOn} onUse={onReactUse} />}
        </div>
        {frame && !written && words !== '' && (
          <Link to={`/app/post/${post.id}`} className="v8f-cap">
            <span className="v8f-cap-t" data-testid="post-caption">
              {words}
            </span>
          </Link>
        )}
        {frame && <TakeCommentLine postId={post.id} />}
        {below}
      </article>
    </div>
  )
}

/** "1 of 3" with the two arrows, over the picture's top edge. */
function GroupBar({ group }: { group: ReactionGroup }) {
  const { at, count, go, names } = group
  return (
    <div className="v8f-cf-group" role="group" aria-label={`Reaction ${at + 1} of ${count}`} data-testid="v8-reaction-group" data-at={at}>
      <button type="button" onClick={() => go(at - 1)} disabled={at === 0} aria-label={at > 0 ? `Previous: ${names[at - 1]}’s reaction` : 'Previous reaction'}>
        <V8Icon name="chev" size={18} />
      </button>
      <span aria-hidden="true">
        {names.map((n, i) => (
          <i key={`${n}-${i}`} data-on={i === at ? '' : undefined} />
        ))}
      </span>
      <button type="button" onClick={() => go(at + 1)} disabled={at === count - 1} aria-label={at < count - 1 ? `Next: ${names[at + 1]}’s reaction` : 'Next reaction'}>
        <V8Icon name="chev" size={18} />
      </button>
    </div>
  )
}
