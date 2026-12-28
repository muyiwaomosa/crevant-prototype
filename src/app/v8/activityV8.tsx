import { useEffect, useState, type ReactNode } from 'react'
import clsx from 'clsx'
import { Link } from 'react-router-dom'
import type { FollowedCreator, Post, PostMedia } from '../api'
import { useAppApi } from '../AppApiContext'
import { MemberAvatar, When, profilePath } from '../components'
import { commentText } from '../commentPhotos'
import { PhotoThumb } from '../media'
import { usePostReaction } from '../reactions'
import { VideoThumb } from '../video'
import { actorsText, rowPath, type FeedItem, type FeedRow } from '../activityFeed'
import { personStyle } from './person'
import { ReactionThumbArt, thumbFromTake } from './reactionThumb'
import './activity.css'

/**
 * Activity, the calmer look (design_v3; founder approved, Dec 28, 2026): the big title, three underlined tabs, then plain
 * rows: the person's picture in their ring, one line saying what happened, the time, and on the right the post it is
 * about (a reaction in its corner frame) or Follow. No boxes and no kind badges: the words say it.
 */
export function V8ActivityHead({ action }: { action?: ReactNode }) {
  return (
    <div className="v8a-head" data-testid="activity-title-row">
      <h1 className="v8a-title" data-testid="activity-title">
        Activity
      </h1>
      {action}
    </div>
  )
}

/** What happened, in one line: a comment or a mention says its words. */
export function activityLine(row: FeedRow): { who: string; what: string } {
  const who = actorsText(row.actors)
  const i = row.items[0]
  const words = row.items.length === 1 && i.excerpt !== null ? commentText(i.excerpt) : ''
  const quote = words ? `: “${words}”` : ''
  switch (row.kind) {
    case 'comment':
      return { who, what: words ? `commented${quote}` : 'commented on your post' }
    case 'reply':
      return { who, what: words ? `replied${quote}` : 'replied to your comment' }
    case 'mention':
      return { who, what: `mentioned you${quote}` }
    case 'like':
      return { who, what: 'liked your post' }
    case 'take':
      return { who, what: 'reacted to your post' }
    case 'repost':
      return { who, what: 'reposted your post' }
    case 'follow':
      return { who, what: row.actors.length > 1 ? 'followed you' : 'started following you' }
    case 'post':
      return { who, what: 'shared a new post' }
  }
}

export function V8ActivityRow({ row, onOpen, following, onFollowed }: { row: FeedRow; onOpen?: () => void; /** Who the member follows; null until known (then no Follow is offered). */ following: ReadonlySet<string> | null; onFollowed: (id: string, on: boolean) => void }) {
  const { who, what } = activityLine(row)
  const newest = row.items[0]
  const to = rowPath(row)
  const about = row.items.find((x) => x.postId && x.kind !== 'follow') ?? null
  const grouped = row.actors.length > 1
  const inner = (
    <>
      <span className="v8a-faces" data-many={grouped ? '' : undefined} aria-hidden="true" data-testid="activity-avatars">
        {row.actors.slice(0, 2).map((a) => (
          <span key={a.id} className="v8a-ring" style={personStyle(a.id)}>
            <MemberAvatar member={a} size={grouped ? 28 : 40} />
          </span>
        ))}
      </span>
      <span className="v8a-text">
        <span className="v8a-line">
          <b>{who}</b> {what}
        </span>
        <span className="v8a-when">
          {row.unread && <span className="v8a-dot" data-testid="activity-unread-dot" aria-hidden="true" />}
          <When iso={newest.at} />
        </span>
      </span>
      {about && <AboutThumb item={about} />}
      {row.unread && <span className="sr-only">, Unread</span>}
    </>
  )
  return (
    <li className="v8a-row" data-testid="activity-row" data-kind={row.kind} data-unread={row.unread ? 'true' : 'false'} data-count={row.items.length}>
      {to ? (
        <Link to={to} onClick={onOpen} className="v8a-open">
          {inner}
        </Link>
      ) : (
        <button type="button" onClick={onOpen} className="v8a-open">
          {inner}
        </button>
      )}
      {row.kind === 'follow' && !grouped && following && profilePath(newest.actor) && <FollowBack person={newest.actor} following={following.has(newest.actor.id)} onChange={(on) => onFollowed(newest.actor.id, on)} />}
    </li>
  )
}

/** The post it is about: its picture, or a reaction's corner frame (both pictures, from the batched reaction read). */
function AboutThumb({ item }: { item: FeedItem }) {
  const id = item.postId!
  const media: PostMedia | null = item.media && (item.media.kind === 'photo' || item.media.kind === 'video') ? item.media : null
  const reaction = usePostReaction(id, item.kind === 'take' || media !== null)?.reaction ?? null
  if (reaction)
    return (
      <span className="v8a-thumb" aria-hidden="true" data-testid="activity-thumb" data-reaction="true">
        <ReactionThumbArt d={thumbFromTake({ id, author: item.actor, body: '', likeCount: 0, media } as unknown as Post, reaction)} size="mini" />
      </span>
    )
  if (!media) return null
  return (
    <span className="v8a-thumb" aria-hidden="true" data-testid="activity-thumb">
      {media.kind === 'photo' ? <PhotoThumb post={{ id, media } as Post} /> : <VideoThumb post={{ id, media } as Post} />}
    </span>
  )
}

/** Follow someone who just followed you, without leaving the list. */
function FollowBack({ person, following, onChange }: { person: { id: string; displayName: string }; following: boolean; onChange: (on: boolean) => void }) {
  const api = useAppApi()
  const [busy, setBusy] = useState(false)
  async function toggle() {
    setBusy(true)
    try {
      if (following) await api.unfollow(person.id)
      else await api.follow(person.id, 'other')
      onChange(!following)
    } catch {
      /* the button keeps its state */
    } finally {
      setBusy(false)
    }
  }
  return (
    <button
      type="button"
      className={clsx('v8a-follow')}
      aria-pressed={following}
      aria-label={following ? `Following ${person.displayName}, tap to unfollow` : `Follow ${person.displayName}`}
      disabled={busy}
      onClick={() => void toggle()}
      data-testid="activity-follow"
    >
      {following ? 'Following' : 'Follow'}
    </button>
  )
}

/** Who the member follows, read once and only when a follow is listed (`active`); null until known. */
export function useFollowingIds(active: boolean): [ReadonlySet<string> | null, (id: string, on: boolean) => void] {
  const api = useAppApi()
  const [ids, setIds] = useState<ReadonlySet<string> | null>(null)
  useEffect(() => {
    if (!active || !api.following) return
    let live = true
    api.following().then(
      (l: FollowedCreator[] | null) => live && l && setIds(new Set(l.map((x) => x.id))),
      () => undefined,
    )
    return () => {
      live = false
    }
  }, [api, active])
  return [
    ids,
    (id, on) =>
      setIds((prev) => {
        const next = new Set(prev ?? [])
        if (on) next.add(id)
        else next.delete(id)
        return next
      }),
  ]
}
