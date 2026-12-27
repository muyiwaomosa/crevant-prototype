import { useEffect, useState, type CSSProperties, type ReactNode } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { Check, Heart, Play, Share, Tag } from 'lucide-react'
import { discoverTopicPostsOf, type DiscoverPersonCard, type Post, type ReactionItem } from '../api'
import type { CatalogInterest, MyInterests, PopularKind, SearchAll } from '../api/ux13Topics'
import { useAppApi, useMaybeMyProfile } from '../AppApiContext'
import { ErrorNote, MemberAvatar, profilePath, useLoad } from '../components'
import { BackButton, useUrlChoice } from '../navigation'
import { usePhotoLinks } from '../media'
import { useVideoLinks, useVideoPoster } from '../video'
import { markMediaBroken, mosaicKind, useBrokenMedia, useKeptGridScroll } from '../mosaicGrid'
import { tileExcerpt, tileLabel } from '../profileGrid'
import { formatDuration } from '../videoPrep'
import { VideoPlaceholder } from '../videoPlaceholder'
import { usePostReaction, usePostReactions } from '../reactions'
import { SplitpostReactionIcon } from '../reactionIcon'
import { resolvesDark, useDeviceDark, useThemeChoice } from '../theme'
import { useToast } from '../../components/ui'
import { V8GlassButton, v8FieldStyle } from '../v8Primitives'
import { V8_LIGHT_RINGS, paletteField, type V8Skin, usePostField, useV8Field } from '../v8Colour'
import { useKnownPostSkin } from '../postExtras'
import { skinField } from '../postSkins'
import {
  CACHE,
  FollowButton,
  InterestButton,
  LINK_STATE,
  Scroller,
  SIGNATURE_PAGE,
  discoverPills,
  hasPicture,
  postsInInterest,
  heroPost,
  interestPath,
  latestDiscoverPosts,
  loadCreatorsFrom,
  useCatalog,
  useUx13Discover,
} from '../discover13'
import { TOP_REACTIONS_PATH } from './topReactionsPath'
import { ReactionThumbArt, reactionLabel, thumbFromItem, thumbFromTake, useFrontIsPicture, type ReactionThumbData } from './reactionThumb'
import { FitTitle } from './fitTitle'
import { VideoFrame } from './videoFrame'
import { tileMediaHeight, tileShape, useLearnedShapes, type TileShape } from './tileShape'
import './discover.css'

/**
 * v8 redesign (design_v3; the founder-approved "v8" prototype, Dec 25, 2026; simplified in v8.2): Discover, its search
 * results and the interest page. Rendered only while design_v3 is on (discover13.tsx picks these then); with it off Discover is exactly
 * as before. Styles in discover.css, every selector under :root[data-design-v3].
 *
 * The reads are the ones the app already makes (Discover's since PR #436; Top reactions and the reactions feed from
 * Home's former rails). Only numbers a read gives are shown: likes (likeCount), a video's length (durationMs) and the
 * Top reactions page's own counts. Ranking is the server's (Popular, likes), never Connection Points.
 *
 * Light skin ("light but loud"): blocks rotate the fixed palette by position. Dark skin ("full colour"): each block takes
 * a colour sampled from its own picture (v8Colour.ts), starting from the palette colour.
 */

/** The skin, from the app's theme setting (the foundation sets data-theme="dark" from the same reading). */
export function useV8Skin(): V8Skin {
  return resolvesDark(useThemeChoice(), useDeviceDark()) ? 'dark' : 'light'
}

/** The pills' dot colours (prototype PILLC), cycling by position. */
export const V8_PILL_COLOURS: Record<V8Skin, readonly string[]> = {
  light: ['#2447A6', '#FF6B4A', '#E0A100', '#2B9A84', '#6D5BD0'],
  dark: ['#FF6B4A', '#FFC233', '#2FD39A', '#A796FF', '#7FB8FF'],
}

const FOR_YOU = 'for-you'
type Pill = ReturnType<typeof discoverPills>[number]
type MemberSummaryLike = { id: string; username: string; displayName: string }
const firstName = (name: string) => name.trim().split(/\s+/)[0] || name

// ---------------------------------------------------------------------------
// A post's picture: the photo's feed variant or the video's poster (never the file). A failure is reported to the
// failed-media registry so every list closes up around it. v8.3: a video without a poster gives its own frame instead
// (`frame`, the signed video link; videoFrame.tsx), never the empty placeholder.

type PictureChildren = (src: string | null, onError: () => void, frame?: string | null) => ReactNode
function Picture({ post, children }: { post: Post; children: PictureChildren }) {
  return post.media?.kind === 'video' ? <PosterOf post={post}>{children}</PosterOf> : <PhotoOf post={post}>{children}</PhotoOf>
}
function PhotoOf({ post, children }: { post: Post; children: PictureChildren }) {
  const { links, failed } = usePhotoLinks(post.id)
  useEffect(() => {
    if (links === null) markMediaBroken(post.id)
  }, [links, post.id])
  return <>{children(links?.feed ?? null, () => (markMediaBroken(post.id), failed()))}</>
}
function PosterOf({ post, children }: { post: Post; children: PictureChildren }) {
  const media = post.media?.kind === 'video' ? post.media : null
  // Every video asks for its links (the shared, batched cache): the poster when it has one, else the file for its frame.
  const links = useVideoLinks(media ? post.id : null)
  const frame = links && !links.poster && links.src ? links.src : null
  return <>{children(links?.poster ?? null, () => markMediaBroken(post.id), frame)}</>
}

function Cover({ src, onError, testId = 'discover-cover', className = 'v8d-cover', frame = null, onSize }: { src: string | null; onError: () => void; testId?: string; className?: string; frame?: string | null; onSize?: (width: number, height: number) => void }) {
  if (!src && frame) return <VideoFrame src={frame} onError={onError} onSize={onSize} className={className} testId="v8-video-frame" />
  if (!src) return null
  return <img src={src} alt="" decoding="async" loading="lazy" className={className} onError={onError} onLoad={onSize ? (e) => onSize(e.currentTarget.naturalWidth, e.currentTarget.naturalHeight) : undefined} data-testid={testId} />
}

const videoMs = (p: Post) => (p.media?.kind === 'video' && p.media.durationMs > 0 ? p.media.durationMs : 0)

function VideoBadge({ post }: { post: Post }) {
  if (post.media?.kind !== 'video') return null
  const ms = videoMs(post)
  return (
    <span className="v8d-vid" aria-hidden="true" data-testid="v8-video-badge">
      <Play className="size-3 fill-current" strokeWidth={2} />
      {ms > 0 && <span>{formatDuration(ms)}</span>}
    </span>
  )
}

// ---------------------------------------------------------------------------
// The colour tiles: a picture over a colour footer (the post's words, the creator and the likes), or, for a words
// post, the words on the colour. Two columns, tall and short alternating (the prototype's masonry rhythm).

/** The tiles' fixed heights (px) and the gap: tall and short alternate as in the prototype (col 1 tall then short). */
export const V8_TILE = { tall: 260, short: 208, gap: 10 } as const

/** A tile's colour footer (px): the caption and the creator under the picture (tall 260 - 180, short 208 - 128). */
export const V8_TILE_FOOT = 80
/** The column's width (px) before the grid is measured: a 390px phone (16px margins, the 10px gap). */
export const V8_COLUMN_DEFAULT = 174

/** Where a tile sits (gridPlacements): `wide` spans both columns (column is then 1). */
export type GridPlacement = { column: number; row: number; span: number; tall: boolean; shape: TileShape | null; media: number | null; wide: boolean }

/**
 * Where each tile sits: column (1 or 2) and its rows (1px rows). Tiles go left, right, left, right in reading order (the
 * DOM order a screen reader follows), each column stacking its own; tall on the first and fourth of every four.
 * v8.3: given the tiles' shapes (tileShape.ts) and the column's width, a picture tile is as tall as its picture in its
 * own shape (4:5, 1:1) plus the footer; a words tile, or a picture of unknown size, keeps tall and short.
 * v8.3 (founder, Dec 26: "a landscape video should show in that size and fill the screen"): a landscape picture spans
 * both columns, its 16:9 picture at the grid's full width. It starts below the lower of the two columns and both
 * columns start again below it, left first, with the tall and short rhythm from its start; the order is never changed
 * and nothing overlaps.
 */
export function gridPlacements(count: number, shapes?: ReadonlyArray<TileShape | null>, columnWidth = V8_COLUMN_DEFAULT): GridPlacement[] {
  const tops = [1, 1]
  const out: GridPlacement[] = []
  const fullWidth = columnWidth * 2 + V8_TILE.gap
  // The tile's place among the column tiles since the grid's start or the last full-width tile.
  let k = 0
  for (let i = 0; i < count; i++) {
    const shape = shapes?.[i] ?? null
    if (shape === 'landscape') {
      const row = Math.max(tops[0], tops[1])
      const media = tileMediaHeight('landscape', fullWidth)
      const span = media + V8_TILE_FOOT
      out.push({ column: 1, row, span, tall: false, shape, media, wide: true })
      tops[0] = tops[1] = row + span + V8_TILE.gap
      k = 0
      continue
    }
    const c = k % 2
    const tall = k % 4 === 0 || k % 4 === 3
    k++
    const media = shape ? tileMediaHeight(shape, columnWidth) : null
    const span = media !== null ? media + V8_TILE_FOOT : tall ? V8_TILE.tall : V8_TILE.short
    out.push({ column: c + 1, row: tops[c], span, tall: shape ? shape === 'portrait' : tall, shape, media, wide: false })
    tops[c] += span + V8_TILE.gap
  }
  return out
}

/** A placement's CSS grid position. */
export const gridCellStyle = (a: GridPlacement): CSSProperties => ({ gridColumn: a.wide ? '1 / -1' : a.column, gridRow: `${a.row} / span ${a.span}` })

/** The grid's column width (px), measured as the screen changes; the 390px phone's until then. */
function useColumnWidth(): [(el: HTMLElement | null) => void, number] {
  const [width, setWidth] = useState(V8_COLUMN_DEFAULT)
  const [el, ref] = useState<HTMLElement | null>(null)
  useEffect(() => {
    if (!el || typeof ResizeObserver === 'undefined') return
    const measure = () => {
      const w = el.getBoundingClientRect().width
      if (w > 0) setWidth(Math.round((w - V8_TILE.gap) / 2))
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [el])
  return [ref, width]
}

export function V8Grid({ posts, label, ranked = false, start = 0, testId }: { posts: Post[]; label: string; ranked?: boolean; start?: number; testId?: string }) {
  const skin = useV8Skin()
  // Dark skin: each tile's sampled hue, by post, so the next tile in reading order never repeats its neighbour's.
  const [hues, setHues] = useState<Record<string, number>>({})
  const report = (id: string, hue: number) => setHues((h) => (h[id] === hue ? h : { ...h, [id]: hue }))
  const [ref, columnWidth] = useColumnWidth()
  // v8.3: a take (a post that reacts to another) is shown as the Reactions tab shows it (the Stacked reaction thumbnail),
  // in every tab; from the same batched, cached read the tiles' reaction badges use. Its tile keeps the tall and short rhythm.
  const takes = usePostReactions(posts.map((p) => p.id))
  const reactionOf = (p: Post) => takes.info.get(p.id)?.reaction ?? null
  // v8.3: a picture's shape is the stored one; a record without a size learns it from the picture once it loads.
  const shapes = useLearnedShapes()
  const visual = (p: Post) => hasPicture(p) || p.media?.kind === 'video'
  const at = gridPlacements(posts.length, posts.map((p) => (!reactionOf(p) && visual(p) ? shapes.shapeFor(p) : null)), columnWidth)
  return (
    <ul ref={ref} className="v8d-grid" aria-label={label} data-testid={testId}>
      {posts.map((post, i) => (
        <li key={post.id} className="v8d-cell" data-wide={at[i].wide ? '' : undefined} style={gridCellStyle(at[i])}>
          {reactionOf(post) ? (
            <V8ReactionTile d={thumbFromTake(post, reactionOf(post))} index={i + start} skin={skin} tall={at[i].tall} rank={ranked ? i + 1 : 0} />
          ) : (
            <V8Tile post={post} index={i + start} skin={skin} rank={ranked ? i + 1 : 0} tall={at[i].tall} shape={at[i].shape} media={at[i].media} avoidHue={i > 0 ? hues[posts[i - 1].id] : undefined} onHue={report} onSize={tileShape(post) ? undefined : shapes.learn} />
          )}
        </li>
      ))}
    </ul>
  )
}

type TileProps = {
  post: Post
  index: number
  skin: V8Skin
  rank: number
  tall: boolean
  shape?: TileShape | null
  media?: number | null
  avoidHue?: number
  onHue: (id: string, hue: number) => void
  /** Given only when the record has no size: the loaded picture's natural size, so the grid learns its shape. */
  onSize?: (id: string, width: number, height: number) => void
}

function V8Tile(props: TileProps) {
  if (!hasPicture(props.post) && props.post.media?.kind !== 'video') return <TileBody {...props} src={null} onError={() => undefined} />
  return <Picture post={props.post}>{(src, onError, frame) => <TileBody {...props} src={src} onError={onError} frame={frame ?? null} />}</Picture>
}

function TileBody({ post, index, skin, rank, tall, shape = null, media = null, avoidHue, onHue, onSize, src, onError, frame = null }: TileProps & { src: string | null; onError: () => void; frame?: string | null }) {
  // One post, one colour: a photo or video tile is coloured as its Home card and post page are (sampled from the same
  // picture, in both skins, under the same record: usePostField), and a creator's chosen skin already read elsewhere wins.
  const pictured = hasPicture(post) || post.media?.kind === 'video'
  const poster = useVideoPoster(post.media?.kind === 'video' ? post.id : null)
  const sampleSrc = hasPicture(post) ? (src ?? undefined) : post.media?.kind === 'video' ? poster : null
  const auto = usePostField({ postId: post.id, sampleId: pictured ? `post:${post.id}` : null, src: sampleSrc, index: index + 1, skin: pictured ? 'dark' : skin, avoidHue })
  const field = skinField(useKnownPostSkin(post.id), skin, auto)
  useEffect(() => {
    if (skin === 'dark' || pictured) onHue(post.id, field.hue)
  }, [skin, pictured, post.id, field.hue, onHue])
  const video = post.media?.kind === 'video'
  const words = hasPicture(post) || video ? null : tileExcerpt(post.body)
  const caption = tileExcerpt(post.body)
  // A reaction (take) says so, as the mosaic tile does.
  const take = !!usePostReaction(post.id)?.reaction
  const base = tileLabel(post, { take, length: videoMs(post) > 0, handle: false })
  const label = rank ? `Number ${rank}. ${base}` : base
  return (
    <Link
      to={`/app/post/${post.id}`}
      state={LINK_STATE}
      aria-label={label}
      className="v8d-tile"
      data-tall={tall ? '' : undefined}
      data-shape={words === null && shape ? shape : undefined}
      data-kind={words !== null ? 'text' : (post.media?.kind ?? 'text')}
      data-post-id={post.id}
      data-testid="mosaic-tile"
      style={v8FieldStyle(field)}
    >
      {words === null && (
        <span className="v8d-tile-media" aria-hidden="true" style={media !== null ? { height: media } : undefined}>
          {video && !hasPicture(post) && <VideoPlaceholder testId="v8-video-neutral" />}
          <Cover src={src} onError={onError} testId="v8-tile-picture" frame={video ? frame : null} onSize={onSize ? (w, h) => onSize(post.id, w, h) : undefined} />
        </span>
      )}
      {rank > 0 && (
        <i className="v8d-rank" aria-hidden="true" data-testid="v8-rank">
          {rank}
        </i>
      )}
      {(take || video) && (
        <span className="v8d-badges" aria-hidden="true">
          {take && (
            <span className="v8d-take" data-testid="mosaic-reaction-badge">
              <SplitpostReactionIcon className="size-[18px]" />
            </span>
          )}
          <VideoBadge post={post} />
        </span>
      )}
      <span className="v8d-tile-foot" aria-hidden="true">
        {words !== null ? <b className="v8d-tile-words">{words}</b> : caption && <b className="v8d-tile-cap">{caption}</b>}
        <small className="v8d-tile-by">
          <span className="truncate">{firstName(post.author.displayName)}</span>
          {post.likeCount > 0 && (
            <>
              <span>·</span>
              <Heart className="size-3 shrink-0" strokeWidth={2.4} />
              <span className="tabular-nums">{post.likeCount.toLocaleString('en')}</span>
            </>
          )}
        </small>
      </span>
    </Link>
  )
}

/**
 * Reactions as tiles (v8.3, founder Dec 25: "the reactions posts don't have thumbnails"; "a unique thumbnail to capture
 * the essence of the reaction"): the same masonry as V8Grid, each tile led by the Stacked reaction thumbnail
 * (reactionThumb.tsx: both posts, both people and "Reacted to X"), then the reaction's words (when its card shows a
 * picture; a words reaction's card already holds them), the reactor and the likes.
 */
export function V8ReactionGrid({ items, label, testId }: { items: ReactionThumbData[]; label: string; testId?: string }) {
  const skin = useV8Skin()
  const isBroken = useBrokenMedia()
  const shown = items.filter((d) => !isBroken(d.id))
  const at = gridPlacements(shown.length)
  return (
    <ul className="v8d-grid" aria-label={label} data-testid={testId}>
      {shown.map((d, i) => (
        <li key={d.id} className="v8d-cell" style={gridCellStyle(at[i])}>
          <V8ReactionTile d={d} index={i} skin={skin} tall={at[i].tall} />
        </li>
      ))}
    </ul>
  )
}

function V8ReactionTile({ d, index, skin, tall, rank = 0 }: { d: ReactionThumbData; index: number; skin: V8Skin; tall: boolean; rank?: number }) {
  const field = skinField(useKnownPostSkin(d.id), skin, usePostField({ postId: d.id, sampleId: null, src: null, index: index + 1, skin }))
  const caption = tileExcerpt(d.body)
  const pictured = useFrontIsPicture(d)
  return (
    <Link
      to={`/app/post/${d.id}`}
      state={LINK_STATE}
      aria-label={rank ? `Number ${rank}. ${reactionLabel(d)}` : reactionLabel(d)}
      className="v8d-tile v8d-rxtile"
      data-tall={tall ? '' : undefined}
      data-kind="reaction"
      data-ranked={rank > 0 ? '' : undefined}
      data-post-id={d.id}
      data-testid="mosaic-tile"
      style={v8FieldStyle(field)}
    >
      <span className="v8d-tile-media" aria-hidden="true">
        <ReactionThumbArt d={d} size="tile" field={field} />
      </span>
      {rank > 0 && (
        <i className="v8d-rank" aria-hidden="true" data-testid="v8-rank">
          {rank}
        </i>
      )}
      <span className="v8d-tile-foot" aria-hidden="true">
        {pictured && caption && <b className="v8d-tile-cap">{caption}</b>}
        <small className="v8d-tile-by">
          <span className="truncate">{firstName(d.reactor.displayName)}</span>
          {d.likeCount > 0 && (
            <>
              <span>·</span>
              <Heart className="size-3 shrink-0" strokeWidth={2.4} />
              <span className="tabular-nums">{d.likeCount.toLocaleString('en')}</span>
            </>
          )}
        </small>
      </span>
    </Link>
  )
}

export function V8GridSkeleton({ label = 'Loading posts' }: { label?: string }) {
  return (
    <div className="v8d-grid v8d-skeleton" role="status" aria-label={label} data-testid="v8-grid-skeleton">
      {[0, 1].map((c) => (
        <div key={c} className="v8d-col">
          {[0, 1].map((r) => (
            <span key={r} className="v8d-skel-tile" data-tall={(c + r) % 2 === 0 ? '' : undefined} />
          ))}
        </div>
      ))}
    </div>
  )
}

// ---------------------------------------------------------------------------
// A section head: the title (Inter 800), an optional "See all" link and an optional sub line.

function SectionHead({ id, title, sub, subTestId, seeAll }: { id: string; title: string; sub?: string | null; subTestId?: string; seeAll?: ReactNode }) {
  return (
    <div className="v8d-sh">
      <div className="min-w-0">
        <h2 id={id} className="v8d-sh-title">
          {title}
        </h2>
        {sub && (
          <p className="v8d-sub" data-testid={subTestId}>
            {sub}
          </p>
        )}
      </div>
      {seeAll}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Discover (v8.2, founder review Dec 25: "simplify; For you should show what the member is likely to enjoy; Interests an
// option showing the categories and creators"): one segmented control under the search, For you | Interests |
// Reactions (Reactions moved here from Home). discover13.tsx draws the control and the address (?tab=); these are the
// views. Only the reads Discover already makes.
//
// - For you (V8ForYou): one stream of posts. The member's interests first (one app_discover_topic_posts read each, in
//   the order chosen, one from each in turn), then this week's Popular in those interests, then the rest of Popular
//   (trending overall); with no interests chosen, the For you feed (app_discover_feed) then Popular. Each post once, the
//   member's own left out. One compact "Creators you may like" row after the first tiles. Shown a page at a time.
// - Interests (V8InterestsView): every interest as a colour tile, the member's own first and marked, each opening its
//   interest page; then creators to follow (app_discover_creators).
// - Reactions (V8ReactionsView): Top reactions (app_top_reactions) and the latest reactions from the people they follow
//   and their Clique (app_reactions_feed). Each part hides when its read is missing or empty.

/** How many of the member's interests For you reads (one app_discover_topic_posts read each, the same read a pill makes). */
export const FOR_YOU_READS = 3
/** For you's page: the tiles shown at first and added by each Show more. */
export const FOR_YOU_PAGE = 12
/** The Creators you may like row comes after this many tiles (or after the stream when it is shorter). */
export const FOR_YOU_CREATORS_AFTER = 6

/**
 * The member's interests as Discover reads them: For you, then their own interests (a chosen topic counts as its
 * interest), else the catalog's standard interests (discoverPills' own rule). `own` says whether the interests are the
 * member's.
 */
export function v8DiscoverPills(catalog: CatalogInterest[], mine: MyInterests | null | undefined): { pills: Pill[]; own: boolean } {
  const base = discoverPills(catalog, mine)
  if (base[0]?.id === FOR_YOU) return { pills: base, own: false }
  return { pills: [{ id: FOR_YOU, label: 'For you', interest: null }, ...base], own: true }
}

/** Whether a post belongs to one of the interests: its topic (where the server gives it) names the interest or a topic of it. */
export function postInInterests(p: Pick<Post, 'topic'>, interests: ReadonlyArray<Pick<CatalogInterest, 'id' | 'legacySlug' | 'topics'>>): boolean {
  const t = p.topic
  if (!t) return false
  return interests.some((i) => t === i.id || (!!i.legacySlug && t === i.legacySlug) || i.topics.some((x) => x.id === t))
}

/** Several lists, one from each, in turn (the first of each, then the second ...), each post once. */
export function interleave(lists: ReadonlyArray<readonly Post[]>): Post[] {
  const out: Post[] = []
  const seen = new Set<string>()
  const longest = Math.max(0, ...lists.map((l) => l.length))
  for (let i = 0; i < longest; i++)
    for (const l of lists) {
      const p = l[i]
      if (p && !seen.has(p.id)) (seen.add(p.id), out.push(p))
    }
  return out
}

/** "Travel", "Travel and Art", "your interests": what a line calls the interests it covers. */
export function interestsTitle(interests: ReadonlyArray<{ label: string }>): string {
  if (interests.length === 1) return interests[0].label
  if (interests.length === 2) return `${interests[0].label} and ${interests[1].label}`
  return 'your interests'
}

/**
 * For you's stream, in order: the member's interests' posts (one from each list in turn), then Popular's posts in those
 * interests (by topic, or already read in them), then the rest of Popular as the server ranks it. Each post once; the
 * member's own and any whose picture failed are left out.
 */
export function forYouStream(lists: ReadonlyArray<readonly Post[]>, popular: readonly Post[], interests: ReadonlyArray<Pick<CatalogInterest, 'id' | 'legacySlug' | 'topics'>>, me: string | null, broken: (id: string) => boolean = () => false): Post[] {
  const keep = (p: Post) => p.author.id !== me && !broken(p.id)
  const first = interleave(lists.map((l) => l.filter(keep)))
  const ids = new Set(first.map((p) => p.id))
  const pop = popular.filter((p) => keep(p) && !ids.has(p.id))
  const inThem = interests.length > 0 ? pop.filter((p) => postInInterests(p, interests)) : []
  const rest = pop.filter((p) => !inThem.includes(p))
  const out: Post[] = []
  const seen = new Set<string>()
  for (const p of [...first, ...inThem, ...rest]) if (!seen.has(p.id)) (seen.add(p.id), out.push(p))
  return out
}

/** The catalog and the member's own interests (the same cached reads every view uses). */
function useDiscoverInterests() {
  const api = useAppApi()
  const { myInterests } = useUx13Discover()
  const catalog = useCatalog(`${CACHE}:v3:catalog`)
  const mine = useLoad(async () => (myInterests ? ((await api.ux13Topics?.myInterests()) ?? null) : null), [api, myInterests], { cacheKey: `${CACHE}:v3:mine` })
  const interests = catalog.data?.interests ?? []
  const known = (catalog.data !== undefined || catalog.error !== null) && (mine.data !== undefined || mine.error !== null || !myInterests)
  const { pills, own } = known ? v8DiscoverPills(interests, mine.data) : { pills: [] as Pill[], own: false }
  const ownInterests = own ? pills.flatMap((p) => (p.interest ? [p.interest] : [])) : []
  return { myInterests, catalog, mine, interests, known, own, ownInterests }
}

type Creator = DiscoverPersonCard & { isNewCreator?: boolean }

/** For you. `feed` latest: the newest For you posts instead (Filters); `kind`: photos, videos or words only. */
export function V8ForYou({ feed = 'popular', kind = null, onOwnInterests }: { feed?: 'popular' | 'latest'; kind?: PopularKind | null; onOwnInterests?: (own: boolean) => void }) {
  const api = useAppApi()
  const me = useMaybeMyProfile()?.profile.id ?? null
  const { known, own, ownInterests } = useDiscoverInterests()
  const isBroken = useBrokenMedia()
  useEffect(() => {
    if (known) onOwnInterests?.(own)
  }, [known, own, onOwnInterests])
  const sources = ownInterests.slice(0, FOR_YOU_READS)
  const ids = sources.map((i) => i.id).join(',')
  // The member's interests' reads (a failed one only leaves its posts out), or the For you feed with none chosen.
  const lists = useLoad(
    async (): Promise<Post[][]> => {
      if (!known) return []
      if (feed === 'latest') return [await latestDiscoverPosts(api)]
      if (sources.length === 0) return [(await api.discoverFeed()) ?? []]
      const read = (i: CatalogInterest) => discoverTopicPostsOf(api, { id: i.id, label: i.label, legacySlug: i.legacySlug, source: 'taxonomy' }).then((x) => x ?? [])
      return Promise.all(sources.map((i) => read(i).catch(() => [] as Post[])))
    },
    [api, feed, ids, known],
    { cacheKey: `${CACHE}:v82:for-you:${feed}:${known ? ids || 'feed' : 'wait'}` },
  )
  const popular = useLoad(async () => (feed === 'latest' ? [] : ((await api.ux13Topics?.popularPosts(kind, SIGNATURE_PAGE)) ?? [])), [api, feed, kind], { cacheKey: `${CACHE}:v82:popular:${feed}:${kind ?? 'all'}` })
  const creators = useLoad(() => loadCreatorsFrom(api, null), [api], { cacheKey: `${CACHE}:v8:creators` })
  const [shown, setShown] = useState(FOR_YOU_PAGE)
  const [followed, setFollowed] = useState<Record<string, boolean>>({})
  useKeptGridScroll(`discover:for-you:${feed}:${kind ?? 'all'}`, lists.data !== undefined)
  const ofKind = (p: Post) => !kind || mosaicKind(p) === kind
  const read = (lists.data ?? []).map((l) => l.filter(ofKind))
  const stream =
    feed === 'latest'
      ? (read[0] ?? []).filter((p) => !isBroken(p.id))
      : forYouStream(read, popular.data ?? [], sources, me, isBroken)
  const loading = !known || (lists.data === undefined && lists.error === null) || (feed !== 'latest' && popular.data === undefined && popular.error === null)
  // Creators you may like: people app_discover_creators suggests (never the member, never someone followed), those
  // whose posts are in the stream first, then those posting in the member's interests, then the rest.
  const people = (creators.data?.rows ?? []).filter((c) => c.id !== me && !c.followedByMe)
  const inStream = new Set(stream.map((p) => p.author.id))
  const ranked = [...people.filter((c) => inStream.has(c.id)), ...people.filter((c) => !inStream.has(c.id) && sources.some((i) => postsInInterest(c, i))), ...people.filter((c) => !inStream.has(c.id) && !sources.some((i) => postsInInterest(c, i)))]
  const rowPeople = ranked.slice(0, 8)
  const what = feed === 'latest' ? 'Latest posts' : 'Posts for you'
  if (lists.error !== null && !lists.data) return <ErrorNote error={lists.error} />
  if (loading && stream.length === 0) return <V8GridSkeleton label={`Loading ${what.toLowerCase()}`} />
  if (stream.length === 0)
    return (
      <div className="v8d-empty" data-testid="discover-empty">
        <b>{kind ? 'Nothing of this kind yet' : 'Nothing for you yet'}</b>
        <span>{kind ? 'Try another kind of post in Filters.' : 'New posts appear here as people share them. Pick interests or search for a creator in the meantime.'}</span>
      </div>
    )
  const page = stream.slice(0, shown)
  const head = page.slice(0, FOR_YOU_CREATORS_AFTER)
  const tail = page.slice(FOR_YOU_CREATORS_AFTER)
  const row =
    rowPeople.length > 0 ? (
      <V8CreatorsRow
        people={rowPeople}
        sources={sources}
        following={(id, base) => followed[id] ?? base}
        onFollow={(id) => (f) => setFollowed((m) => ({ ...m, [id]: f }))}
      />
    ) : null
  return (
    <section aria-labelledby="v8d-fy" className="v8d-fy" data-testid="discover-for-you" data-feed={feed} data-scope={feed === 'latest' ? 'latest' : sources.length > 0 ? 'mix' : 'feed'}>
      <h2 id="v8d-fy" className="sr-only">
        {what}
      </h2>
      <div data-testid="discover-grid">
        <V8Grid posts={head} label={what} />
        {row}
        {tail.length > 0 && <V8Grid posts={tail} label={`More ${what.toLowerCase()}`} start={head.length} />}
      </div>
      {stream.length > shown ? (
        <button type="button" className="v8d-btn v8d-more" data-look="secondary" onClick={() => setShown((n) => n + FOR_YOU_PAGE)} data-testid="discover-for-you-more">
          Show more
        </button>
      ) : (
        <p className="v8d-end" data-testid="discover-end">
          {feed === 'latest' ? 'You’re up to date with the newest posts.' : 'You’re up to date. '}
          {feed !== 'latest' && (
            <Link to="/app/discover/popular" className="v8d-end-link" data-testid="discover-popular-link">
              See this week’s popular posts
            </Link>
          )}
        </p>
      )}
    </section>
  )
}

/** Creators you may like: one compact sideways row, each a face, the first name, what they post about and Follow. */
function V8CreatorsRow({ people, sources, following, onFollow }: { people: Creator[]; sources: CatalogInterest[]; following: (id: string, base: boolean) => boolean; onFollow: (id: string) => (f: boolean) => void }) {
  const skin = useV8Skin()
  return (
    <section aria-labelledby="v8d-cyml" className="v8d-cyml" data-testid="discover-creators-row">
      <SectionHead
        id="v8d-cyml"
        title="Creators you may like"
        seeAll={
          <Link to="/app/discover?tab=creators" replace className="v8d-lk" aria-label="See all creators" data-testid="discover-creators-see-all">
            See all
          </Link>
        }
      />
      <Scroller label="Creators you may like" className="v8d-rail v8d-cyml-rail">
        {people.map((c, i) => {
          const to = profilePath(c)
          const ring = paletteField(i, skin).field
          const about = sources.find((s) => postsInInterest(c, s))?.label ?? c.postingTopics[0]?.label ?? (c.isNewCreator ? 'New creator' : null)
          const who = (
            <>
              <span className="v8d-ring v8d-ring-big" style={{ '--v8d-ring': ring } as CSSProperties} aria-hidden="true">
                <MemberAvatar member={c} size={64} />
              </span>
              <span className="v8d-face-name">{firstName(c.displayName)}</span>
              {about && <span className="v8d-face-about">{about}</span>}
            </>
          )
          return (
            <div key={c.id} className="v8d-cy snap-start" data-testid="discover-creator">
              {to ? (
                <Link to={to} className="v8d-cy-link" aria-label={`Open ${c.displayName}`} data-testid="discover-creator-link">
                  {who}
                </Link>
              ) : (
                <div className="v8d-cy-link">{who}</div>
              )}
              <FollowButton person={{ ...c, followedByMe: following(c.id, c.followedByMe) }} source="discover" onChange={onFollow(c.id)} look="v8-row" />
            </div>
          )
        })}
      </Scroller>
    </section>
  )
}

// ---------------------------------------------------------------------------
// Interests: every interest as a colour tile (the member's own first, marked), then creators to follow.

/** An interest as a colour tile: a tag, its name in Archivo capitals (fitted), its description (else its topic count). */
export function V8InterestTile({ interest: i, index, skin, className, testId, mine = false }: { interest: CatalogInterest; index: number; skin: V8Skin; className?: string; testId: string; mine?: boolean }) {
  return (
    <Link
      to={interestPath(i)}
      className={`v8d-it v8-press ${className ?? ''}`}
      style={v8FieldStyle(paletteField(index + 1, skin))}
      aria-label={mine ? `${i.label}, one of your interests` : undefined}
      data-mine={mine ? '' : undefined}
      data-testid={testId}
    >
      <Tag className="v8d-it-tag" strokeWidth={2.2} aria-hidden="true" />
      {mine && (
        <span className="v8d-it-mine" aria-hidden="true" data-testid="discover-interest-mine">
          <Check className="size-3.5" strokeWidth={3} />
          Yours
        </span>
      )}
      <FitTitle text={i.label} className="v8d-it-name" />
      <span className="v8d-it-desc">{i.description || `${i.topics.length} ${i.topics.length === 1 ? 'topic' : 'topics'}`}</span>
    </Link>
  )
}

/** Every interest, two columns of colour tiles (See all interests, /app/discover/topics). */
export function V8InterestsGrid({ interests }: { interests: CatalogInterest[] }) {
  const skin = useV8Skin()
  return (
    <div className="v8d-it-grid" data-testid="topics-grid">
      {interests.map((i, n) => (
        <V8InterestTile key={i.id} interest={i} index={n} skin={skin} testId="topic-tile" />
      ))}
    </div>
  )
}

/**
 * The Interests view: the member's interests first (marked "Yours"), then every other interest, all as colour tiles
 * opening the interest page; Edit (or Choose) your interests; then creators to follow from app_discover_creators.
 */
export function V8InterestsView({ onOwnInterests, root = false }: { onOwnInterests?: (own: boolean) => void; /** v8.3: Discover itself (the interests only; creators live on each interest's page). */ root?: boolean } = {}) {
  const api = useAppApi()
  const skin = useV8Skin()
  const me = useMaybeMyProfile()?.profile.id ?? null
  const { myInterests, catalog, mine, interests, known, own, ownInterests } = useDiscoverInterests()
  const creators = useLoad(async () => (root ? null : await loadCreatorsFrom(api, null)), [api, root], { cacheKey: `${CACHE}:v8:creators${root ? ':none' : ''}` })
  const [followed, setFollowed] = useState<Record<string, boolean>>({})
  useKeptGridScroll('discover:topics', catalog.data !== undefined)
  useEffect(() => {
    if (known) onOwnInterests?.(own)
  }, [known, own, onOwnInterests])
  const ownIds = new Set(ownInterests.map((i) => i.id))
  const others = interests.filter((i) => !ownIds.has(i.id))
  const people = root ? [] : (creators.data?.rows ?? []).filter((c) => c.id !== me && !c.followedByMe).slice(0, 6)
  const canChoose = myInterests && mine.data?.available === true
  let n = 0
  return (
    <div className="flex flex-col" data-testid="discover-interests">
      <section aria-labelledby="v8d-cats" className="v8d-sec v8d-sec-first">
        <SectionHead
          id="v8d-cats"
          title="Interests"
          sub={root ? null : own ? 'Yours first, then everything else on Splitpost' : 'Everything on Splitpost, by interest'}
          seeAll={
            canChoose && (
              <Link to="/app/interests" className="v8d-lk" data-testid={own ? 'discover-edit-interests' : 'discover-choose-interests'}>
                {own ? 'Edit' : 'Choose yours'}
              </Link>
            )
          }
        />
        {catalog.error !== null ? (
          <ErrorNote error={catalog.error} />
        ) : !known ? (
          <TopicsTilesSkeleton />
        ) : (
          <div data-testid="topics-grid" className="v8d-cats">
            {own && ownInterests.length > 0 && (
              <>
                <h3 className="v8d-lhead v8d-cats-head">Your interests</h3>
                <div className="v8d-it-grid" data-testid="discover-your-interests">
                  {ownInterests.map((i) => (
                    <V8InterestTile key={i.id} interest={i} index={n++} skin={skin} testId="topic-tile" mine />
                  ))}
                </div>
              </>
            )}
            {others.length > 0 && (
              <>
                {own && ownInterests.length > 0 && <h3 className="v8d-lhead v8d-cats-head">More interests</h3>}
                <div className="v8d-it-grid" data-testid="discover-all-interests">
                  {others.map((i) => (
                    <V8InterestTile key={i.id} interest={i} index={n++} skin={skin} testId="topic-tile" />
                  ))}
                </div>
              </>
            )}
          </div>
        )}
      </section>
      {people.length > 0 && (
        <section aria-labelledby="v8d-follow" className="v8d-sec" data-testid="discover-creators">
          <SectionHead
            id="v8d-follow"
            title="Creators to follow"
            sub="People posting in the interests here"
            seeAll={
              <Link to="/app/discover?tab=creators" replace className="v8d-lk" aria-label="See all creators" data-testid="discover-creators-see-all">
                See all
              </Link>
            }
          />
          <ul className="v8d-new" role="list">
            {people.map((c, i) => (
              <li key={c.id}>
                <V8CreatorRow creator={c} index={i} skin={skin} following={followed[c.id] ?? c.followedByMe} onFollow={(f) => setFollowed((m) => ({ ...m, [c.id]: f }))} />
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}

function TopicsTilesSkeleton() {
  return (
    <div className="v8d-it-grid" role="status" aria-label="Loading interests" data-testid="v8-interests-loading">
      {[0, 1, 2, 3].map((i) => (
        <span key={i} className="v8d-skel-tile" />
      ))}
    </div>
  )
}

/** A creator to follow: their picture in a coloured ring, their name, their topic and "New creator" (the server's flag), Follow. */
function V8CreatorRow({ creator: c, index, skin, following, onFollow }: { creator: Creator; index: number; skin: V8Skin; following: boolean; onFollow: (f: boolean) => void }) {
  const ring = skin === 'light' ? V8_LIGHT_RINGS[index % V8_LIGHT_RINGS.length] : paletteField(index, 'dark').field
  const to = profilePath(c)
  const topic = c.postingTopics[0]?.label ?? null
  const body = (
    <>
      <span className="v8d-ring" style={{ '--v8d-ring': ring } as CSSProperties} aria-hidden="true">
        <MemberAvatar member={c} size={52} />
      </span>
      <span className="v8d-row-text">
        <b>{c.displayName}</b>
        <span>
          {topic ?? `@${c.username}`}
          {c.isNewCreator === true && (
            <>
              {' · '}
              <span data-testid="new-creator">New creator</span>
            </>
          )}
        </span>
      </span>
    </>
  )
  return (
    <div className="v8d-row" data-testid="creator-row">
      {to ? (
        <Link to={to} className="v8d-row-who" aria-label={`Open ${c.displayName}`}>
          {body}
        </Link>
      ) : (
        <span className="v8d-row-who">{body}</span>
      )}
      <FollowButton person={{ ...c, followedByMe: following }} source="discover" onChange={onFollow} look="v8-row" />
    </div>
  )
}

// ---------------------------------------------------------------------------
// The latest reactions (app_reactions_feed: from the people the member follows and their Clique), as reaction tiles,
// a page at a time by the last one's cursor. v8.3: on the Top reactions page (Discover has no Reactions view now).

/** The latest reactions' page size (app_reactions_feed's own). */
export const REACTIONS_PAGE = 20

export function V8LatestReactionsPart({ first }: { first: ReactionItem[] }) {
  const api = useAppApi()
  const [items, setItems] = useState<ReactionItem[]>(first)
  const [more, setMore] = useState(first.length >= REACTIONS_PAGE)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  useEffect(() => {
    setItems(first)
    setMore(first.length >= REACTIONS_PAGE)
  }, [first])
  const loadMore = async () => {
    const last = items.at(-1)
    if (!last || !api.reactionsFeed) return
    setBusy(true)
    setError(null)
    try {
      const next = (await api.reactionsFeed({ createdAt: last.createdAt, id: last.id }, REACTIONS_PAGE)) ?? []
      setItems((xs) => [...xs, ...next.filter((n) => !xs.some((x) => x.id === n.id))])
      setMore(next.length >= REACTIONS_PAGE)
    } catch (e) {
      setError(e)
    } finally {
      setBusy(false)
    }
  }
  return (
    <section aria-labelledby="v8d-latr" className="v8d-sec" data-testid="discover-latest-reactions">
      <SectionHead id="v8d-latr" title="Latest reactions" sub="From your Clique and the people you follow" />
      <V8ReactionGrid items={items.map(thumbFromItem)} label="Latest reactions" testId="discover-reactions-grid" />
      {error !== null && <ErrorNote error={error} />}
      {more && (
        <button type="button" disabled={busy} onClick={() => void loadMore()} className="v8d-btn v8d-more" data-look="secondary" data-testid="discover-reactions-more">
          {busy ? 'Loading…' : 'Show more'}
        </button>
      )}
    </section>
  )
}

// ---------------------------------------------------------------------------
// Search results: the same search (app_search_*, ux13Topics.searchAll); filter pills over the same answer (All,
// Creators, Posts, Interests: the prototype's names), then Interests (interests and their topics), Creators and Posts.

type SearchFilter = 'all' | 'creators' | 'posts' | 'topics'
const SEARCH_FILTERS: Array<[SearchFilter, string, string | null]> = [
  ['all', 'All', null],
  ['creators', 'Creators', '#6D5BD0'],
  ['posts', 'Posts', '#FF6B4A'],
  ['topics', 'Interests', '#2B9A84'],
]
const SEARCH_FILTER_KEYS: readonly SearchFilter[] = SEARCH_FILTERS.map(([k]) => k)

export function V8SearchResults({ q, cacheKey }: { q: string; cacheKey: string }) {
  const api = useAppApi()
  const results = useLoad(async () => (await api.ux13Topics?.searchAll(q)) ?? null, [api, q], { cacheKey })
  useKeptGridScroll(`discover-search:${q}`, results.data !== undefined)
  // v8.3 Back: the results filter is in the address (?show=), so Back from a result returns to the same filter.
  const [filter, setFilter] = useUrlChoice<SearchFilter>('show', SEARCH_FILTER_KEYS)
  const data: SearchAll | null | undefined = results.data
  const setFollowing = (id: string, following: boolean) =>
    results.setData((d) => (d ? { ...d, creators: d.creators.map((x) => (x.id === id ? { ...x, followedByMe: following } : x)) } : d))
  if (results.error !== null && !data) return <ErrorNote error={results.error} />
  if (data === undefined) return <V8GridSkeleton label="Searching" />
  const none = !data || (data.creators.length === 0 && data.topics.length === 0 && data.posts.length === 0)
  const show = (what: SearchFilter) => filter === 'all' || filter === what
  return (
    <div className="flex flex-col" data-testid="discover-search-results" data-v8="search" aria-live="polite">
      {none ? (
        <div className="v8d-empty" data-testid="discover-search-empty">
          <b>No results for “{q}”</b>
          <span>Try a topic like Football (Soccer) or Gospel, or a creator's name.</span>
        </div>
      ) : (
        <>
          <div role="group" aria-label="Show results" className="v8d-pills no-scrollbar" data-testid="v8-search-filters">
            {SEARCH_FILTERS.map(([key, label, colour]) => (
              <button
                key={key}
                type="button"
                className="v8d-pill"
                aria-pressed={filter === key}
                data-on={filter === key ? 'true' : undefined}
                data-dot={colour ? '' : undefined}
                style={colour ? ({ '--v8d-pc': colour } as CSSProperties) : undefined}
                onClick={() => setFilter(key)}
                data-testid={`v8-search-filter-${key}`}
              >
                {label}
              </button>
            ))}
          </div>
          {show('topics') && data.topics.length > 0 && (
            <section aria-labelledby="v8d-s-topics">
              <h2 id="v8d-s-topics" className="v8d-lhead">
                Interests
              </h2>
              <div className="v8d-tags">
                {data.topics.map((t) => (
                  <Link key={t.id} to={t.kind === 'interest' ? interestPath(t) : `${interestPath({ id: t.interest })}/${encodeURIComponent(t.id)}`} className="v8d-tag">
                    <Tag className="size-4 shrink-0" strokeWidth={2} aria-hidden="true" />
                    {t.label}
                    {t.kind === 'topic' && <span className="font-medium">&nbsp;· {t.interestLabel}</span>}
                  </Link>
                ))}
              </div>
            </section>
          )}
          {show('creators') && data.creators.length > 0 && (
            <section aria-labelledby="v8d-s-creators">
              <h2 id="v8d-s-creators" className="v8d-lhead">
                Creators
              </h2>
              <ul className="v8d-list" role="list" data-testid="v8-search-creators">
                {data.creators.map((c) => {
                  const to = profilePath(c)
                  const who = (
                    <>
                      <MemberAvatar member={c} size={48} />
                      <span className="v8d-list-text">
                        <b>{c.displayName}</b>
                        <span>@{c.username}</span>
                      </span>
                    </>
                  )
                  return (
                    <li key={c.id} className="v8d-list-row" data-testid="creator-row">
                      {to ? (
                        <Link to={to} className="v8d-list-who">
                          {who}
                        </Link>
                      ) : (
                        <span className="v8d-list-who">{who}</span>
                      )}
                      <FollowButton person={c} source="search" onChange={(f) => setFollowing(c.id, f)} look="v8-row" />
                    </li>
                  )
                })}
              </ul>
            </section>
          )}
          {show('posts') && data.posts.length > 0 && (
            <section aria-labelledby="v8d-s-posts">
              <h2 id="v8d-s-posts" className="v8d-lhead">
                Posts
              </h2>
              <V8Grid posts={data.posts} label={`Posts matching ${q}`} testId="discover-search-grid" />
            </section>
          )}
          {filter !== 'all' &&
            ((filter === 'topics' && data.topics.length === 0) || (filter === 'creators' && data.creators.length === 0) || (filter === 'posts' && data.posts.length === 0)) && (
              <div className="v8d-empty" data-testid="discover-search-filter-empty">
                <b>No {filter === 'topics' ? 'interests' : filter} for “{q}”</b>
                <span>Try All to see everything that matched.</span>
              </div>
            )}
        </>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// The interest page (and a topic's page): the picture full bleed fading into its colour, the "Interest" kicker, the
// name huge, the description, Follow and Share; the sub-topics; the creators in it; Top and New; the posts.

type TopicSort = 'top' | 'new' | 'reactions'
const TOPIC_TABS: Array<[TopicSort, string]> = [
  ['top', 'Top'],
  ['new', 'New'],
  ['reactions', 'Reactions'],
]
const TOPIC_SORTS: readonly TopicSort[] = TOPIC_TABS.map(([k]) => k)

type InterestCreator = MemberSummaryLike & { listed: boolean; followedByMe: boolean; postingTopics: DiscoverPersonCard['postingTopics']; isNewCreator?: boolean }

/**
 * The interest page's creators: those app_discover_creators lists who post in it (the interest, one of its topics or
 * its legacy slug; on a topic's page, that topic), in the read's order, then the authors of the posts read so far.
 * Each once, never the member.
 */
export function interestCreators(rows: readonly Creator[], posts: readonly Post[], interest: CatalogInterest, topic: { id: string } | null, me: string | null): InterestCreator[] {
  const inIt = (c: Creator) => (topic ? c.postingTopics.some((t) => t.id === topic.id) : postsInInterest(c, interest))
  const out: InterestCreator[] = []
  const seen = new Set<string>(me ? [me] : [])
  for (const c of rows) if (!seen.has(c.id) && inIt(c)) (seen.add(c.id), out.push({ ...c, listed: true }))
  for (const p of posts) if (!seen.has(p.author.id)) (seen.add(p.author.id), out.push({ ...p.author, listed: false, followedByMe: false, postingTopics: [] }))
  return out
}

export function V8TopicView({
  interest,
  topic,
  title,
  blurb,
  posts,
  error,
  more,
  busy,
  onMore,
  myInterests,
  node,
}: {
  interest: CatalogInterest
  topic: { id: string; label: string } | null
  title: string
  blurb: string
  posts: Post[] | null
  error: unknown
  more: boolean
  busy: boolean
  onMore: () => void
  myInterests: boolean
  node: string
}) {
  const skin = useV8Skin()
  const me = useMaybeMyProfile()?.profile.id ?? null
  const isBroken = useBrokenMedia()
  const navigate = useNavigate()
  // v8.3 Back: Top, New or Reactions is in the address (?sort=), so Back from a post opened here returns to it.
  const [sort, setSort] = useUrlChoice<TopicSort>('sort', TOPIC_SORTS)
  const list = (posts ?? []).filter((p) => !isBroken(p.id))
  const hero = heroPost(list, isBroken)
  // Top: the most liked of the posts read so far (likes only, never Connection Points); New: newest first, as read.
  // Reactions (the prototype's third tab): the posts read so far that are reactions (takes), from the same batched read
  // the tiles' reaction badges use; the tab shows only once that read has answered and found some.
  const takes = usePostReactions(list.map((p) => p.id))
  const reactionPosts = list.filter((p) => !!takes.info.get(p.id)?.reaction)
  const tabs = TOPIC_TABS.filter(([key]) => key !== 'reactions' || (takes.settled && reactionPosts.length > 0))
  const current: TopicSort = tabs.some(([k]) => k === sort) ? sort : 'top'
  const shown = current === 'top' ? [...list].sort((a, b) => b.likeCount - a.likeCount) : current === 'reactions' ? reactionPosts : list
  // Creators in it (v8.3, founder: "creators in those areas"): app_discover_creators (the read Discover already makes;
  // it takes no interest, so its rows are kept by the interests they post in, which each row carries), then the other
  // people whose posts are on the page. Never the member.
  const api = useAppApi()
  const creators = useLoad(() => loadCreatorsFrom(api, null), [api], { cacheKey: `${CACHE}:v8:creators` })
  const [followed, setFollowed] = useState<Record<string, boolean>>({})
  // Shown once the read has answered, so its creators never arrive in front of a row already snapped in place.
  const people = creators.data !== undefined || creators.error !== null ? interestCreators(creators.data?.rows ?? [], list, interest, topic, me) : []
  const solid = useScrolledPast(240)
  return (
    <section aria-label={title} className="v8d-topic" data-testid="topic-page" data-v8-push="" data-v8="topic">
      <div className="v8d-bar" data-clear={solid ? undefined : ''} data-testid="v8-topic-bar">
        <BackButton parent={topic ? interestPath(interest) : '/app/discover'} className="v8d-back" />
        <span className="v8d-bar-title" aria-hidden={!solid}>
          {solid ? title : ''}
        </span>
        <ShareInterest title={title} />
      </div>
      {hero ? (
        <Picture post={hero}>{(src, onError, frame) => <TopicHero interest={interest} topic={topic} title={title} blurb={blurb} post={hero} src={src} frame={frame ?? null} onError={onError} skin={skin} myInterests={myInterests} node={node} />}</Picture>
      ) : (
        <TopicHero interest={interest} topic={topic} title={title} blurb={blurb} post={null} src={null} onError={() => undefined} skin={skin} myInterests={myInterests} node={node} />
      )}
      {!topic && interest.topics.length > 0 && (
        <nav aria-label={`Topics in ${interest.label}`}>
          <ul className="v8d-pills v8d-subtopics no-scrollbar" data-testid="v8-subtopics">
            {interest.topics.map((t, i) => (
              <li key={t.id}>
                <Link to={`${interestPath(interest)}/${encodeURIComponent(t.id)}`} className="v8d-pill" data-dot="" style={{ '--v8d-pc': V8_PILL_COLOURS[skin][i % 5] } as CSSProperties}>
                  {t.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      )}
      {people.length > 0 && (
        <section aria-labelledby="v8d-t-creators" className="v8d-sec" data-testid="v8-interest-creators">
          <SectionHead
            id="v8d-t-creators"
            title={`Creators in ${title}`}
            seeAll={
              <Link to="/app/discover?tab=creators" className="v8d-lk" aria-label="See all creators" data-testid="v8-interest-creators-see-all">
                See all
              </Link>
            }
          />
          <Scroller label={`Creators in ${title}`} className="v8d-rail v8d-cyml-rail">
            {people.slice(0, 12).map((c, i) => {
              const ring = paletteField(i, skin).field
              const to = profilePath(c)
              const about = c.listed ? (c.postingTopics.find((t) => t.id === node)?.label ?? c.postingTopics[0]?.label ?? (c.isNewCreator ? 'New creator' : null)) : 'Posts here'
              const inner = (
                <>
                  <span className="v8d-ring v8d-ring-big" style={{ '--v8d-ring': ring } as CSSProperties} aria-hidden="true">
                    <MemberAvatar member={c} size={64} />
                  </span>
                  <span className="v8d-face-name">{firstName(c.displayName)}</span>
                  {about && <span className="v8d-face-about">{about}</span>}
                </>
              )
              return (
                <div key={c.id} className="v8d-cy snap-start" data-testid="v8-interest-creator-card" data-listed={c.listed ? '' : undefined}>
                  {to ? (
                    <Link to={to} className="v8d-cy-link" aria-label={c.displayName} data-testid="v8-interest-creator">
                      {inner}
                    </Link>
                  ) : (
                    <span className="v8d-cy-link" data-testid="v8-interest-creator">
                      {inner}
                    </span>
                  )}
                  {c.listed && <FollowButton person={{ ...c, followedByMe: followed[c.id] ?? c.followedByMe }} source="discover" onChange={(f) => setFollowed((m) => ({ ...m, [c.id]: f }))} look="v8-row" />}
                </div>
              )
            })}
          </Scroller>
        </section>
      )}
      {error !== null && <ErrorNote error={error} />}
      {posts === null && error === null ? (
        <V8GridSkeleton />
      ) : posts && posts.length === 0 && error === null ? (
        <div className="v8d-empty v8d-empty-card" data-testid="topic-empty">
          <b>No posts in {title} yet</b>
          <span>Be the first to post about it.</span>
          <button type="button" onClick={() => navigate('/app/new')} className="v8d-btn" data-look="primary">
            Create a post
          </button>
        </div>
      ) : (
        list.length > 0 && (
          <>
            <div role="tablist" aria-label={`Posts in ${title}`} className="v8d-seg" data-testid="v8-interest-tabs">
              {tabs.map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={current === key}
                  tabIndex={current === key ? 0 : -1}
                  className="v8d-seg-btn"
                  onClick={() => setSort(key)}
                  onKeyDown={(e) => {
                    // Arrow keys move between the tabs (and choose), wrapping at the ends.
                    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
                    e.preventDefault()
                    const at = tabs.findIndex(([k]) => k === current)
                    const next: TopicSort = tabs[(at + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length][0]
                    setSort(next)
                    ;(e.currentTarget.parentElement?.querySelector(`[data-testid="v8-interest-tab-${next}"]`) as HTMLElement | null)?.focus()
                  }}
                  data-testid={`v8-interest-tab-${key}`}
                >
                  {label}
                </button>
              ))}
            </div>
            <div role="tabpanel" aria-label={current === 'top' ? 'Top posts' : current === 'new' ? 'New posts' : 'Reactions'}>
              {current === 'reactions' ? (
                <>
                  <V8ReactionGrid items={reactionPosts.map((p) => thumbFromTake(p, takes.info.get(p.id)?.reaction ?? null))} label={`Reactions in ${title}`} testId="v8-interest-grid" />
                  <Link to={TOP_REACTIONS_PATH} className="v8d-more-link v8d-more-link-solo" data-testid="v8-interest-top-reactions">
                    Top reactions across Splitpost
                  </Link>
                </>
              ) : (
                <V8Grid posts={shown} label={`Posts in ${title}`} start={1} testId="v8-interest-grid" />
              )}
            </div>
            {more && (
              <button type="button" disabled={busy} onClick={onMore} className="v8d-btn v8d-more" data-look="secondary" data-testid="v8-interest-more">
                {busy ? 'Loading…' : 'Show more'}
              </button>
            )}
          </>
        )
      )}
    </section>
  )
}

function TopicHero({ interest, topic, title, blurb, post, src, frame = null, onError, skin, myInterests, node }: { interest: CatalogInterest; topic: { id: string; label: string } | null; title: string; blurb: string; post: Post | null; src: string | null; frame?: string | null; onError: () => void; skin: V8Skin; myInterests: boolean; node: string }) {
  const field = useV8Field({ id: post?.id ?? null, src, index: 0, skin })
  return (
    <header className="v8d-thero" data-image={post && (src || frame) ? 'post' : 'none'} data-post-id={post?.id} style={v8FieldStyle(field)} data-testid="v8-topic-hero">
      {post && (
        <span className="v8d-thero-media" aria-hidden="true">
          <Cover src={src} onError={onError} testId="v8-topic-cover" frame={frame} />
          <span className="v8d-thero-fade" />
        </span>
      )}
      <div className="v8d-thero-body">
        <span className="v8d-thero-kick">
          <Tag className="size-3.5" strokeWidth={2.2} aria-hidden="true" />
          {topic ? 'Topic' : 'Interest'}
        </span>
        <FitTitle as="h1" text={title} className="v8d-thero-name" />
        {topic && (
          <Link to={interestPath(interest)} className="v8d-thero-part">
            Part of {interest.label}
          </Link>
        )}
        <p className="v8d-thero-blurb">{blurb}</p>
        <div className="v8d-thero-acts">
          {myInterests && <InterestButton interest={interest} node={node} look="v8" />}
          <ShareInterest title={title} inline />
        </div>
      </div>
    </header>
  )
}

/** Share: the page's own address (members only), through the phone's share sheet where there is one, else copied. */
function ShareInterest({ title, inline = false }: { title: string; inline?: boolean }) {
  const toast = useToast()
  const { pathname } = useLocation()
  const share = async () => {
    // The page's own address (no query or state), from the router.
    const url = new URL(pathname, window.location.origin).href
    try {
      if (typeof navigator.share === 'function') {
        await navigator.share({ title, url })
        return
      }
      await navigator.clipboard.writeText(url)
      toast({ tone: 'success', title: 'Link copied' })
    } catch (e) {
      if ((e as { name?: string } | null)?.name === 'AbortError') return
      toast({ tone: 'danger', title: 'Couldn’t share this page. Try again.' })
    }
  }
  if (inline)
    return (
      <button type="button" className="v8d-btn" data-look="pill" onClick={() => void share()} data-testid="v8-topic-share">
        <Share className="size-4" strokeWidth={2.2} aria-hidden="true" />
        Share
      </button>
    )
  return <V8GlassButton label={`Share ${title}`} on="media" icon={<Share className="size-5" strokeWidth={2.2} />} onClick={() => void share()} className="v8d-bar-share" testId="v8-topic-share-top" />
}

/** Whether the window has scrolled past `y` (the clear header turns solid). */
function useScrolledPast(y: number): boolean {
  const [past, setPast] = useState(false)
  useEffect(() => {
    const on = () => setPast(window.scrollY > y)
    on()
    window.addEventListener('scroll', on, { passive: true })
    return () => window.removeEventListener('scroll', on)
  }, [y])
  return past
}

