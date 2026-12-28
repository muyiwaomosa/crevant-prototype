import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { X } from 'lucide-react'
import type { Post, ReactionOriginal, TakePiece } from '../api'
import { useAppApi, useMaybeMyProfile } from '../AppApiContext'
import { profilePath, When, useLoad } from '../components'
import { TakeCommentLine } from '../conversations'
import { PhotoThumb } from '../media'
import { useHideMemberChrome } from '../memberChrome'
import { useBack } from '../navigation'
import { ORIGINAL_SOUND_VOLUME, ORIGINAL_SOUND_WORD, RecordedReaction } from '../reactionPlayer'
import { useReactionSplit } from '../reactionIcon'
import { originalNoun, useVideoReactionsOpen } from '../reactionChooser'
import { usePostReaction, useReactionsOn } from '../reactions'
import { spokenTime } from '../reactionTimeline'
import { PostVideo } from '../video'
import { NEXT_REACTION_ORIGINAL_SOUND, reactionOriginalSound, setReactionOriginalSound, type ReactionOriginalSound } from '../videoAutoplay'
import { LinkedText } from '../../lib/linkify'
import { CinemaCards, CinemaContext, useCinema, type Cinema, type CinemaSound, type CinemaState } from './cinemaCards'
import { useV8React, type V8ReactionParts } from './otherPost'
import { PostReactionsRail } from './postReactions'
import { useV8StatusOverMedia } from './otherShared'
import { personStyle } from './person'
import { ReactionGlow, thumbFromTake } from './reactionThumb'
import { V8Icon } from './homeShared'
import './cinema.css'

/**
 * A reaction's own page as Cinema cards (design_v3; founder approved, Dec 28, 2026; it replaces the stacked and picture
 * in picture view on this page). A dark stage lit by the two pictures: the reaction and its original as two equal cards,
 * one control for both, and under them what the reactor said and the post's actions. The other reactions to the same
 * post are the segments along the top: a swipe, or the arrows, moves between them. The comments follow below.
 *
 * Nothing new is read or counted. The original plays here as a preview (counted = false: never a place to earn,
 * SP-PRODUCT-004 3.1); an uploaded reaction's own video counts as on any post's page, a recorded one never did.
 *
 * Only for a reaction whose original is live. The others (an original that is gone, words shown at a moment) keep their
 * own presentation (otherPost.tsx V8ReactionDetail).
 */

const NARROW = '(max-width: 699.98px)'
const media = () => (typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia(NARROW) : null)
/** On a phone the stage takes the whole screen; on a wide one it sits in the page, with the navigation beside it. */
function useNarrow(): boolean {
  return useSyncExternalStore(
    (on) => {
      const m = media()
      m?.addEventListener?.('change', on)
      return () => m?.removeEventListener?.('change', on)
    },
    () => media()?.matches ?? true,
    () => true,
  )
}

/** The most segments shown: beyond this they would be too thin to read (the rest are in More reactions). */
const MOST = 12

export function V8ReactionCinema(p: V8ReactionParts & { pieces: TakePiece[] | null }) {
  const { post, reaction, body } = p
  const original = reaction.original as ReactionOriginal
  const api = useAppApi()
  const me = useMaybeMyProfile()?.profile.id
  const navigate = useNavigate()
  const location = useLocation()
  const back = useBack(p.parent)
  const split = useReactionSplit(post, reaction)
  const from = location.state as { play?: boolean } | null
  // A reaction can't be reacted to: React answers the original instead, on the same rules as on its own page.
  const reactionsOpen = useVideoReactionsOpen() && useReactionsOn()
  const onOriginal = usePostReaction(original.id)
  const answer = useV8React(original)
  const canAnswer = !p.canReact && reactionsOpen && onOriginal?.takeAllowed === true && original.author.id !== me
  useHideMemberChrome(useNarrow())
  useV8StatusOverMedia(true)
  const takes = useLoad(async () => (api.postTakes ? await api.postTakes(original.id).catch(() => null) : null), [api, original.id])
  const list = useMemo(() => {
    const all = takes.data ?? []
    const here = all.findIndex((t) => t.id === post.id)
    if (here < 0) return [post, ...all].slice(0, MOST)
    const start = Math.max(0, Math.min(here - Math.floor(MOST / 2), all.length - MOST))
    return all.slice(start, start + MOST)
  }, [takes.data, post])
  const at = Math.max(
    0,
    list.findIndex((t) => t.id === post.id),
  )
  const name = post.author.displayName
  const noun = originalNoun(original.media)
  const cinema: Cinema = {
    close: (
      <button type="button" className="cine-glass" onClick={back} aria-label="Close" data-testid="nav-back">
        <X aria-hidden="true" />
      </button>
    ),
    menu: p.menu,
    count: list.length,
    at,
    go: (by) => {
      const to = list[at + by]
      // In place of this one, so Close goes back to where the first was opened from.
      if (to) navigate(`/app/post/${to.id}`, { replace: true, state: { ...(location.state as object | null), play: true } })
    },
    reactor: { id: post.author.id, name, to: profilePath(post.author) },
    original: { id: original.id, authorId: original.author.id, name: original.author.displayName, noun },
  }
  const words = body.trim()
  // A reaction of words alone has them on its card: not a second time below.
  const wordsOnCard = !p.recorded && !post.media
  return (
    <article ref={p.watch} aria-label={`Post by ${name}`} className="v8o-rx cine" data-testid="post" data-post-id={post.id} data-variant="reaction" data-v8="cinema" style={personStyle(post.author.id)}>
      <ReactionGlow d={thumbFromTake(post, reaction)} />
      <div className="cine-stage" data-testid="v8-reaction-stage">
        <CinemaContext.Provider value={cinema}>
          {p.recorded && p.pieces ? (
            <RecordedReaction key={post.id} takeId={post.id} original={original} pieces={p.pieces} creditName={original.author.displayName} reactorName={name} identity autoStart={from?.play === true} />
          ) : (
            <UploadedReaction key={post.id} post={post} original={original} autoStart={from?.play === true} />
          )}
        </CinemaContext.Provider>
        <div className="cine-foot" data-testid="v8-reaction-box">
          {words !== '' && !wordsOnCard && (
            <CinemaCaption key={post.id} text={words} />
          )}
          <p className="cine-by">
            {name} · <When iso={post.createdAt} />
          </p>
          <footer className="v8f-acts cine-acts" data-testid="post-actions">
            {p.like}
            {p.comments}
            {p.share}
            {(p.canReact || canAnswer) && (
              <button type="button" className="v8f-react" onClick={p.canReact ? p.onReact : answer.open} aria-label={p.canReact ? undefined : `React to ${original.author.displayName}’s ${noun}`} data-testid="v8-react">
                <V8Icon name="react" size={18} />
                React
              </button>
            )}
          </footer>
        </div>
      </div>
      <div className="cine-more">
        {(split || p.views) && (
          <div className="cine-line">
            {split?.chip}
            {p.views}
          </div>
        )}
        {split?.panel}
        <TakeCommentLine postId={post.id} />
        {p.tags}
        {p.after}
        {answer.sheet}
      </div>
      <PostReactionsRail post={original} canReact={false} exclude={post.id} title="More reactions" read={takes} />
    </article>
  )
}

/** What the reactor said: two lines, and all of it on a tap where there is more. */
function CinemaCaption({ text }: { text: string }) {
  const [open, setOpen] = useState(false)
  const long = text.length > 80 || text.split('\n').length > 2
  return (
    <div className="cine-capbox">
      <p className="cine-cap" data-open={open || !long ? '' : undefined} data-testid="post-caption">
        <LinkedText text={text} />
      </p>
      {long && (
        <button type="button" className="cine-capmore" aria-expanded={open} onClick={() => setOpen(!open)} data-testid="v8-cinema-caption-more">
          {open ? 'Less' : 'More'}
        </button>
      )}
    </div>
  )
}

/** While the page learns which kind of reaction this is: the empty stage, so nothing else flashes first. */
export function V8ReactionLoading({ parent, label }: { parent: string; label: string }) {
  const back = useBack(parent)
  useHideMemberChrome(useNarrow())
  return (
    <article aria-label={label} aria-busy="true" className="v8o-rx cine" data-testid="v8-reaction-loading">
      <div className="cine-stage">
        <div className="cine-tools cine-tools-wait">
          <button type="button" className="cine-glass" onClick={back} aria-label="Close" data-testid="nav-back">
            <X aria-hidden="true" />
          </button>
        </div>
        <p className="sr-only" role="status">
          Loading reaction
        </p>
      </div>
    </article>
  )
}

const videoIn = (el: HTMLElement | null) => el?.querySelector('video') ?? null
const ms = (n: number) => (Number.isFinite(n) ? n * 1000 : 0)

/**
 * An uploaded reaction (a video or a photo) or a written one, beside its original. The lead video is the reaction's own,
 * else the original's; it keeps the clock, and the other follows it: played, paused and moved with it, at rest once it
 * has ended. The players are the app's own (PostVideo, without the browser's controls), so signing, expired links,
 * errors and what counts are exactly as on any post.
 */
function UploadedReaction({ post, original, autoStart }: { post: Post; original: ReactionOriginal; autoStart: boolean }) {
  const cinema = useCinema()!
  const own = post.media?.kind === 'photo' || post.media?.kind === 'video' ? post.media : null
  const theirs = original.media?.kind === 'photo' || original.media?.kind === 'video' ? original.media : null
  const originalPost = { id: original.id, media: original.media, author: original.author, body: original.body, createdAt: original.createdAt } as Post
  const reactionBox = useRef<HTMLDivElement>(null)
  const originalBox = useRef<HTMLDivElement>(null)
  const ownVideo = own?.kind === 'video'
  const theirVideo = theirs?.kind === 'video'
  const leadMs = ownVideo ? own.durationMs : theirVideo ? theirs.durationMs : 0
  const [state, setState] = useState<CinemaState>('ready')
  const [t, setT] = useState(0)
  const [total, setTotal] = useState(leadMs)
  const [level, setLevel] = useState<ReactionOriginalSound>(() => (ownVideo ? reactionOriginalSound() : 'full'))
  const lead = () => videoIn((ownVideo ? reactionBox : originalBox).current)
  const follower = () => (ownVideo && theirVideo ? videoIn(originalBox.current) : null)
  // Their sound applies to whichever video the button is about: the original's while there is one, else the reaction's.
  const applyLevel = (l: ReactionOriginalSound) => {
    const v = theirVideo ? videoIn(originalBox.current) : videoIn(reactionBox.current)
    if (!v) return
    try {
      v.volume = l === 'lowered' ? ORIGINAL_SOUND_VOLUME.lowered : 1
    } catch {
      // A browser that fixes the level (iOS Safari): muted still applies.
    }
    v.muted = l === 'muted'
  }
  const levelRef = useRef(level)
  levelRef.current = level
  const tryPlay = (v: HTMLVideoElement | null, refused?: () => void) => {
    try {
      const q = v?.play?.()
      if (q && typeof q.catch === 'function') q.catch(() => refused?.())
    } catch {
      refused?.()
    }
  }
  const align = (force = false) => {
    const l = lead()
    const f = follower()
    if (!l || !f) return
    const end = Number.isFinite(f.duration) && f.duration > 0 ? f.duration : theirs?.kind === 'video' ? theirs.durationMs / 1000 : 0
    const over = end > 0 && l.currentTime >= end
    if (force || (!over && Math.abs(f.currentTime - l.currentTime) > 0.4)) f.currentTime = over ? end : l.currentTime
    if (!l.paused && !l.ended && !over) {
      if (f.paused) tryPlay(f)
    } else if (!f.paused) f.pause()
  }
  // Media events do not bubble: captured on each box, so a player that mounts later (its link arrives) is heard too.
  useEffect(() => {
    const box = (ownVideo ? reactionBox : originalBox).current
    if (!box || (!ownVideo && !theirVideo)) return
    const on = (e: Event) => {
      const v = e.target as HTMLVideoElement
      if (!(v instanceof HTMLVideoElement)) return
      if (e.type === 'loadedmetadata' || e.type === 'durationchange') {
        if (Number.isFinite(v.duration) && v.duration > 0) setTotal(ms(v.duration))
        return
      }
      setT(ms(v.currentTime))
      if (e.type === 'play') {
        applyLevel(levelRef.current)
        setState('playing')
      } else if (e.type === 'pause') setState(v.ended ? 'ended' : 'paused')
      else if (e.type === 'ended') setState('ended')
      align(e.type === 'seeked' || e.type === 'play')
    }
    const kinds = ['play', 'pause', 'ended', 'timeupdate', 'seeked', 'loadedmetadata', 'durationchange']
    kinds.forEach((k) => box.addEventListener(k, on, true))
    return () => kinds.forEach((k) => box.removeEventListener(k, on, true))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ownVideo, theirVideo])
  // Opened by its Play on Home, or from the reaction before it: it starts as soon as its player is there. A browser that
  // refuses leaves it ready, with Play in the middle.
  useEffect(() => {
    if (!autoStart) return
    let tries = 0
    const timer = setInterval(() => {
      const v = lead()
      if (!v && ++tries < 40) return
      clearInterval(timer)
      if (v?.paused) tryPlay(v)
    }, 100)
    return () => clearInterval(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoStart])
  const toggle = () => {
    const l = lead()
    if (!l) return
    if (!l.paused && !l.ended) return l.pause()
    if (l.ended || state === 'ended') l.currentTime = 0
    // Both start inside the tap: a browser that needs one allows the two.
    tryPlay(l)
    const f = follower()
    if (f && !(Number.isFinite(f.duration) && l.currentTime >= f.duration)) tryPlay(f)
  }
  const seek = (to: number) => {
    const l = lead()
    if (!l) return
    l.currentTime = to / 1000
    setT(to)
    align(true)
  }
  const whose = theirVideo ? `${original.author.displayName}’s sound` : 'Sound'
  const sound: CinemaSound | null =
    ownVideo || theirVideo
      ? {
          level,
          label: `${whose}: ${ORIGINAL_SOUND_WORD[level]}`,
          onClick: () => {
            const next = ownVideo && theirVideo ? NEXT_REACTION_ORIGINAL_SOUND[level] : level === 'muted' ? 'full' : 'muted'
            setLevel(next)
            applyLevel(next)
            if (ownVideo && theirVideo) setReactionOriginalSound(next)
          },
        }
      : null
  const picture = (box: typeof reactionBox, who: Post, m: typeof own, text: string, counted: boolean): ReactNode => (
    <div ref={box} className="cine-fill">
      {m?.kind === 'video' ? (
        <PostVideo post={who} bare counted={counted} />
      ) : m?.kind === 'photo' ? (
        <span className="cine-fill" role="img" aria-label={m.description || `Photo by ${who.author.displayName}`}>
          <PhotoThumb post={who} />
        </span>
      ) : (
        <p className="cine-words" data-long={text.length > 140 ? '' : undefined}>
          <LinkedText text={text} />
        </p>
      )}
    </div>
  )
  return (
    <CinemaCards
      cinema={cinema}
      label={`${cinema.reactor.name}’s reaction to ${cinema.original.name}’s ${cinema.original.noun}`}
      reaction={picture(reactionBox, post, own, post.body, true)}
      original={picture(originalBox, originalPost, theirs, original.body, false)}
      state={ownVideo || theirVideo ? state : null}
      onToggle={toggle}
      t={t}
      total={total}
      onSeek={seek}
      spoken={spokenTime}
      sound={sound}
    />
  )
}
