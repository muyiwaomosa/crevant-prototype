import { useState, type CSSProperties, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Flame, Heart, Play } from 'lucide-react'
import type { AppApi, MemberSummary, Post, PostMedia } from '../api'
import { useAppApi } from '../AppApiContext'
import { ErrorNote, MemberAvatar, useLoad } from '../components'
import { useFeaturesState } from '../onboarding'
import { useDesignV3On } from '../designV2'
import { PhotoThumb } from '../media'
import { VideoThumb } from '../video'
import { paletteField, ringFor, type V8Field } from '../v8Colour'
import { v8FieldStyle } from '../v8Primitives'
import { V8BackBar, V8BigTitle, clock, shortCount, useV8Skin } from './otherShared'

/**
 * v8 redesign (design_v3): Top reactions (O14), the most-liked reactions Today, This week and All-time, from the
 * backend read app_top_reactions (ranked by likes received in the window only, never Connection Points; the server
 * applies the visibility rules and the champions_excluded cohort exclusion). Reached from Home's Top reactions See all.
 *
 * States: loading (skeleton rows), nothing qualifies yet (a designed empty state, per tab), an error (ErrorNote with
 * Try again), and the read missing (member Production) or reactions off: a quiet "not available" panel. With design_v3
 * off the page does not exist (not found, as before).
 *
 * Points text: none but today's plain "50/50" label, and only while live_points and reaction_identity are on.
 */

// The read's shapes (src/app/api.ts, branch claude/v8-reactions-data: ReactionItem, TopReactionItem).
export type TopReactionsWindow = 'today' | 'week' | 'all'
type ReactionMediaInfo = { kind: 'photo' | 'video'; source: 'post' | 'sequence'; width: number | null; height: number | null; hasPoster: boolean; durationSeconds: number | null }
export type TopReaction = {
  id: string
  createdAt: string
  body: string
  media: ReactionMediaInfo | null
  reactor: MemberSummary
  original: { id: string; creator: MemberSummary; media: PostMedia | null }
  splitWithUsername: string
  likeCount: number
  likedByMe: boolean
  rank: number
  windowLikeCount: number
}
type TopReactionsRead = { topReactions?: (window: TopReactionsWindow, limit?: number) => Promise<TopReaction[] | null> }

/** The read, when this build's data layer has it (absent: the page says it isn't available). */
export function topReactionsRead(api: AppApi): TopReactionsRead['topReactions'] {
  const read = (api as AppApi & TopReactionsRead).topReactions
  return read ? read.bind(api) : undefined
}

const TABS: Array<{ id: TopReactionsWindow; label: string; kicker: string; empty: string }> = [
  { id: 'today', label: 'Today', kicker: 'Number one today', empty: 'No reaction has been liked today yet. Check back later, or react to a post you love.' },
  { id: 'week', label: 'This week', kicker: 'Number one this week', empty: 'No reaction has been liked this week yet. Check back later, or react to a post you love.' },
  { id: 'all', label: 'All-time', kicker: 'Number one of all time', empty: 'No reaction has been liked yet. When people like reactions, the most-loved show up here.' },
]

/** Whether the plain 50/50 label may show (today's gate: live_points and reaction_identity both on). */
function useSplitLabelShown(): boolean {
  const f = useFeaturesState()
  return f?.livePoints === true && f?.reactionIdentity === true
}

export function TopReactionsPage({ fallback }: { fallback: ReactNode }) {
  const v3 = useDesignV3On()
  if (!v3) return <>{fallback}</>
  return <TopReactions />
}

function TopReactions() {
  const api = useAppApi()
  const features = useFeaturesState()
  const [tab, setTab] = useState<TopReactionsWindow>('today')
  const read = topReactionsRead(api)
  const off = features !== null && features !== undefined && features.reactions !== true
  const list = useLoad(async () => (read && !off ? await read(tab, 20) : null), [api, tab, off, !!read])
  const current = TABS.find((t) => t.id === tab)!
  const unavailable = !read || off || list.data === null
  return (
    <div className="v8o-top" data-testid="v8-top-reactions" data-v8-page="top-reactions">
      <V8BackBar parent="/app" title="Top reactions" titleHidden testId="v8-top-bar" />
      <V8BigTitle title="Top reactions" sub="The most-loved reactions, ranked by likes." />
      {unavailable && features !== undefined && !list.loading ? (
        <div className="v8o-state" data-testid="v8-top-unavailable">
          <p className="v8o-state-title">Top reactions isn’t available right now.</p>
          <p className="v8o-state-text">Reactions from people you follow are still on Home and on each post.</p>
        </div>
      ) : (
        <>
          <div className="v8-seg v8o-seg" role="tablist" aria-label="When">
            {TABS.map((t) => (
              <button key={t.id} type="button" role="tab" aria-selected={t.id === tab} aria-controls="v8-top-panel" onClick={() => setTab(t.id)} data-testid={`v8-top-tab-${t.id}`}>
                {t.label}
              </button>
            ))}
          </div>
          <div id="v8-top-panel" role="tabpanel" aria-label={current.label} className="v8o-top-panel">
            {list.error !== null ? (
              <div className="v8o-state" data-tone="error" data-testid="v8-top-error">
                <ErrorNote error={list.error} />
                <button type="button" className="v8-pill" data-tone="secondary" onClick={() => void list.reload()} data-testid="v8-top-retry">
                  Try again
                </button>
              </div>
            ) : list.data === undefined || list.loading ? (
              <TopSkeleton />
            ) : list.data && list.data.length === 0 ? (
              <div className="v8o-state" data-tone="empty" data-testid="v8-top-empty">
                <span className="v8o-state-icon" aria-hidden="true">
                  <Flame />
                </span>
                <p className="v8o-state-title">Nothing here yet</p>
                <p className="v8o-state-text">{current.empty}</p>
              </div>
            ) : (
              list.data && <TopList items={list.data} kicker={current.kicker} />
            )}
          </div>
          <p className="v8o-foot" data-testid="v8-top-foot">
            Ranked by likes on each reaction.
          </p>
        </>
      )}
    </div>
  )
}

function TopSkeleton() {
  return (
    <div className="v8o-top-skel" role="status" aria-label="Loading top reactions" data-testid="v8-top-loading">
      <span className="v8o-skel" data-size="hero" />
      <span className="v8o-skel" />
      <span className="v8o-skel" />
      <span className="v8o-skel" />
    </div>
  )
}

/** The reaction as the media thumbnails read it: a post id (the reaction's own) and its media. */
function reactionAsPost(r: TopReaction): Post | null {
  const m = r.media
  if (!m || m.source !== 'post') return null
  const media: PostMedia =
    m.kind === 'video'
      ? { kind: 'video', width: m.width ?? 720, height: m.height ?? 1280, description: null, durationMs: (m.durationSeconds ?? 0) * 1000, poster: m.hasPoster }
      : { kind: 'photo', width: m.width ?? 1200, height: m.height ?? 1500, description: null }
  return { id: r.id, media, author: r.reactor } as Post
}
function originalAsPost(r: TopReaction): Post | null {
  return r.original.media ? ({ id: r.original.id, media: r.original.media, author: r.original.creator } as Post) : null
}
function Thumb({ post }: { post: Post | null }) {
  if (!post) return <span className="v8o-thumb-none" aria-hidden="true" />
  return post.media?.kind === 'video' ? <VideoThumb post={post} /> : <PhotoThumb post={post} />
}

const first = (m: MemberSummary) => m.displayName.trim().split(/\s+/)[0] || m.displayName
const likesLabel = (n: number) => (n === 1 ? '1 like' : `${n.toLocaleString('en')} likes`)

function TopList({ items, kicker }: { items: TopReaction[]; kicker: string }) {
  const skin = useV8Skin()
  const split = useSplitLabelShown()
  const [hero, ...rest] = items
  return (
    <ol className="v8o-top-list" data-testid="v8-top-list">
      <li>
        <TopHero r={hero} kicker={kicker} field={paletteField(0, skin)} split={split} />
      </li>
      {rest.map((r, i) => (
        <li key={r.id}>
          <TopRow r={r} field={paletteField(i + 1, skin)} ring={ringFor(i, skin, paletteField(i + 1, skin))} split={split} />
        </li>
      ))}
    </ol>
  )
}

function SplitLabel() {
  return (
    <span className="v8o-split-label-chip" data-testid="v8-top-split">
      <span aria-hidden="true" className="v8o-glyph" />
      50/50
    </span>
  )
}

function TopHero({ r, kicker, field, split }: { r: TopReaction; kicker: string; field: V8Field; split: boolean }) {
  const own = reactionAsPost(r)
  const orig = originalAsPost(r)
  const main = own ?? orig
  const duration = r.media?.kind === 'video' ? clock(r.media.durationSeconds) : null
  return (
    <Link
      to={`/app/post/${r.id}`}
      className="v8o-top-hero v8-press"
      style={v8FieldStyle(field)}
      aria-label={`Number ${r.rank}: ${r.reactor.displayName} reacted to ${r.original.creator.displayName}. ${likesLabel(r.windowLikeCount)}.`}
      data-testid="v8-top-hero"
    >
      <span className="v8o-top-hero-media" aria-hidden="true">
        <Thumb post={main} />
        <span className="v8o-top-hero-fade" />
        <span className="v8o-top-kicker">
          <Flame />
          {kicker}
        </span>
        {own && orig && (
          <span className="v8o-top-pip">
            <Thumb post={orig} />
          </span>
        )}
        {duration && (
          <span className="v8-vid v8o-top-dur">
            <Play className="fill-current" />
            {duration}
          </span>
        )}
      </span>
      <span className="v8o-top-hero-body" aria-hidden="true">
        <span className="v8o-top-who">
          <MemberAvatar member={r.reactor} size={60} />
          <span>
            <b>{r.reactor.displayName}</b>
            <small>reacted to {r.original.creator.displayName}</small>
          </span>
        </span>
        {r.body && <span className="v8o-top-quote">“{r.body}”</span>}
        <span className="v8o-top-hero-acts">
          <span className="v8o-top-likes">
            <Heart />
            {shortCount(r.windowLikeCount)} likes
          </span>
          {split && <SplitLabel />}
        </span>
      </span>
    </Link>
  )
}

function TopRow({ r, field, ring, split }: { r: TopReaction; field: V8Field; ring: { ring: string; text: string }; split: boolean }) {
  const own = reactionAsPost(r)
  const orig = originalAsPost(r)
  const kind = r.media?.kind === 'video' ? 'Video' : r.media?.kind === 'photo' ? 'Photo' : 'Written'
  const duration = r.media?.kind === 'video' ? clock(r.media.durationSeconds) : null
  return (
    <Link
      to={`/app/post/${r.id}`}
      className="v8o-top-row v8-press"
      style={{ ...v8FieldStyle(field), '--v8-ring': ring.ring } as CSSProperties}
      aria-label={`Number ${r.rank}: ${r.reactor.displayName} reacted to ${r.original.creator.displayName}. ${likesLabel(r.windowLikeCount)}.`}
      data-testid="v8-top-row"
    >
      <span className="v8o-top-rank" aria-hidden="true">
        {r.rank}
      </span>
      <span className="v8o-top-faces" aria-hidden="true">
        <span>
          <MemberAvatar member={r.reactor} size={56} />
        </span>
        <span>
          <Thumb post={own ?? orig} />
        </span>
      </span>
      <span className="v8o-top-text" aria-hidden="true">
        <b>
          {first(r.reactor)} <span className="v8o-arrow">→</span> {first(r.original.creator)}
        </b>
        {r.body && <span className="v8o-top-line">{r.body}</span>}
        <small>
          {kind}
          {duration ? ` · ${duration}` : ''}
          {split ? ' · 50/50' : ''}
        </small>
      </span>
      <span className="v8o-top-count" aria-hidden="true">
        <b>{shortCount(r.windowLikeCount)}</b>
        <small>likes</small>
      </span>
    </Link>
  )
}
