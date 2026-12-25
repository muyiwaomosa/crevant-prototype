import { useEffect, useState, type CSSProperties, type ReactNode } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { Heart, Play, Plus, Share, Sparkles, Tag } from 'lucide-react'
import { discoverTopicPostsOf, type DiscoverPersonCard, type Post } from '../api'
import type { CatalogInterest, MyInterests, SearchAll } from '../api/ux13Topics'
import { useAppApi, useMaybeMyProfile } from '../AppApiContext'
import { ErrorNote, MemberAvatar, profilePath, useLoad } from '../components'
import { BackButton } from '../navigation'
import { usePhotoLinks } from '../media'
import { useVideoLinks } from '../video'
import { markMediaBroken, useBrokenMedia, useKeptGridScroll } from '../mosaicGrid'
import { tileExcerpt, tileLabel } from '../profileGrid'
import { formatDuration } from '../videoPrep'
import { VideoPlaceholder } from '../videoPlaceholder'
import { usePostReaction, usePostReactions } from '../reactions'
import { SplitpostReactionIcon } from '../reactionIcon'
import { resolvesDark, useDeviceDark, useThemeChoice } from '../theme'
import { useToast } from '../../components/ui'
import { V8GlassButton, v8FieldStyle } from '../v8Primitives'
import { V8_LIGHT_RINGS, paletteField, useV8Field, type V8Skin } from '../v8Colour'
import {
  CACHE,
  FollowButton,
  InterestButton,
  InterestFollow,
  LINK_STATE,
  Scroller,
  SIGNATURE_PAGE,
  creatorMosaicPosts,
  discoverPills,
  hasPicture,
  creatorsLine,
  postsInInterest,
  heroPost,
  interestPath,
  loadCreatorsFrom,
  rememberDiscoverPick,
  keptDiscoverPick,
  useCatalog,
  useUx13Discover,
} from '../discover13'
import { FitTitle } from './fitTitle'
import './discover.css'

/**
 * v8 redesign (design_v3; the founder-approved "v8" prototype, Dec 25, 2026): Discover, its search results and the
 * interest page. Rendered only while design_v3 is on (discover13.tsx picks these then); with it off Discover is exactly
 * as before. Styles in discover.css, every selector under :root[data-design-v3].
 *
 * The reads are the ones Discover already makes (PR #436), nothing new except one: the photos on "An interest you might
 * like" come from that interest's own Discover read (app_discover_topic_posts, read-only). Only numbers a read gives are
 * shown: likes (likeCount), a video's length (durationMs) and the hero's "N creators to discover". Ranking is the
 * server's (Popular), never Connection Points.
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
const firstName = (name: string) => name.trim().split(/\s+/)[0] || name

// ---------------------------------------------------------------------------
// A post's picture: the photo's feed variant or the video's poster (never the file). A failure is reported to the
// failed-media registry so every list closes up around it.

function Picture({ post, children }: { post: Post; children: (src: string | null, onError: () => void) => ReactNode }) {
  return post.media?.kind === 'video' ? <PosterOf post={post}>{children}</PosterOf> : <PhotoOf post={post}>{children}</PhotoOf>
}
function PhotoOf({ post, children }: { post: Post; children: (src: string | null, onError: () => void) => ReactNode }) {
  const { links, failed } = usePhotoLinks(post.id)
  useEffect(() => {
    if (links === null) markMediaBroken(post.id)
  }, [links, post.id])
  return <>{children(links?.feed ?? null, () => (markMediaBroken(post.id), failed()))}</>
}
function PosterOf({ post, children }: { post: Post; children: (src: string | null, onError: () => void) => ReactNode }) {
  const media = post.media?.kind === 'video' ? post.media : null
  const links = useVideoLinks(media?.poster ? post.id : null)
  useEffect(() => {
    if (links && !links.poster) markMediaBroken(post.id)
  }, [links, post.id])
  return <>{children(links?.poster ?? null, () => markMediaBroken(post.id))}</>
}

function Cover({ src, onError, testId = 'discover-cover', className = 'v8d-cover' }: { src: string | null; onError: () => void; testId?: string; className?: string }) {
  if (!src) return null
  return <img src={src} alt="" decoding="async" loading="lazy" className={className} onError={onError} data-testid={testId} />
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

/**
 * Where each tile sits: column (1 or 2) and its rows (1px rows). Tiles go left, right, left, right in reading order (the
 * DOM order a screen reader follows), each column stacking its own; tall on the first and fourth of every four.
 */
export function gridPlacements(count: number): Array<{ column: number; row: number; span: number; tall: boolean }> {
  const tops = [1, 1]
  const out: Array<{ column: number; row: number; span: number; tall: boolean }> = []
  for (let i = 0; i < count; i++) {
    const c = i % 2
    const tall = i % 4 === 0 || i % 4 === 3
    const span = tall ? V8_TILE.tall : V8_TILE.short
    out.push({ column: c + 1, row: tops[c], span, tall })
    tops[c] += span + V8_TILE.gap
  }
  return out
}

export function V8Grid({ posts, label, ranked = false, start = 0, testId }: { posts: Post[]; label: string; ranked?: boolean; start?: number; testId?: string }) {
  const skin = useV8Skin()
  // Dark skin: each tile's sampled hue, by post, so the next tile in reading order never repeats its neighbour's.
  const [hues, setHues] = useState<Record<string, number>>({})
  const report = (id: string, hue: number) => setHues((h) => (h[id] === hue ? h : { ...h, [id]: hue }))
  const at = gridPlacements(posts.length)
  return (
    <ul className="v8d-grid" aria-label={label} data-testid={testId}>
      {posts.map((post, i) => (
        <li key={post.id} className="v8d-cell" style={{ gridColumn: at[i].column, gridRow: `${at[i].row} / span ${at[i].span}` }}>
          <V8Tile post={post} index={i + start} skin={skin} rank={ranked ? i + 1 : 0} tall={at[i].tall} avoidHue={i > 0 ? hues[posts[i - 1].id] : undefined} onHue={report} />
        </li>
      ))}
    </ul>
  )
}

type TileProps = { post: Post; index: number; skin: V8Skin; rank: number; tall: boolean; avoidHue?: number; onHue: (id: string, hue: number) => void }

function V8Tile(props: TileProps) {
  if (!hasPicture(props.post)) return <TileBody {...props} src={null} onError={() => undefined} />
  return <Picture post={props.post}>{(src, onError) => <TileBody {...props} src={src} onError={onError} />}</Picture>
}

function TileBody({ post, index, skin, rank, tall, avoidHue, onHue, src, onError }: TileProps & { src: string | null; onError: () => void }) {
  const field = useV8Field({ id: hasPicture(post) ? post.id : null, src, index: index + 1, skin, avoidHue })
  useEffect(() => {
    if (skin === 'dark') onHue(post.id, field.hue)
  }, [skin, post.id, field.hue, onHue])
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
      data-kind={words !== null ? 'text' : (post.media?.kind ?? 'text')}
      data-post-id={post.id}
      data-testid="mosaic-tile"
      style={v8FieldStyle(field)}
    >
      {words === null && (
        <span className="v8d-tile-media" aria-hidden="true">
          {video && !hasPicture(post) ? <VideoPlaceholder testId="v8-video-neutral" /> : <Cover src={src} onError={onError} testId="v8-tile-picture" />}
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
// Discover (v8.1): "For you" first (chosen by default), then the member's interests (with none chosen, the catalog's
// standard interests). For you is the personalised mix: Picked for you (the hero, from the member's first interest that
// has a picture to show), Creators to follow (who post in their interests), Posts in your interests, new creators,
// Trending in your interests (Popular, kept to their interests where the reads say so), an interest they might like and
// Browse interests. An interest pill narrows the same sections to that interest. Only the reads Discover already makes.

/** How many of the member's interests For you reads (one app_discover_topic_posts read each, the same read a pill makes). */
export const FOR_YOU_READS = 3

/**
 * v8.1 pills: For you always first, then the member's own interests (a chosen topic counts as its interest), else the
 * catalog's standard interests (discoverPills' own rule). `own` says whether the interests are the member's.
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

/** "Travel", "Travel and Art", "your interests": what a section's title calls the interests it covers. */
export function interestsTitle(interests: ReadonlyArray<{ label: string }>): string {
  if (interests.length === 1) return interests[0].label
  if (interests.length === 2) return `${interests[0].label} and ${interests[1].label}`
  return 'your interests'
}

export function V8DiscoverBlend({ onOwnInterests }: { onOwnInterests?: (own: boolean) => void } = {}) {
  const api = useAppApi()
  const skin = useV8Skin()
  const me = useMaybeMyProfile()?.profile.id ?? null
  const { myInterests } = useUx13Discover()
  const catalog = useCatalog(`${CACHE}:v3:catalog`)
  const mine = useLoad(async () => (myInterests ? ((await api.ux13Topics?.myInterests()) ?? null) : null), [api, myInterests], { cacheKey: `${CACHE}:v3:mine` })
  const creators = useLoad(() => loadCreatorsFrom(api, null), [api], { cacheKey: `${CACHE}:v8:creators` })
  const [followed, setFollowed] = useState<Record<string, boolean>>({})
  const isFollowing = (id: string, base: boolean) => followed[id] ?? base
  const onFollow = (id: string) => (f: boolean) => setFollowed((m) => ({ ...m, [id]: f }))
  const [saved, setSaved] = useState<MyInterests | null>(null)
  const interests = catalog.data?.interests ?? []
  const ready = catalog.data !== undefined || catalog.error !== null
  const known = ready && (mine.data !== undefined || mine.error !== null || !myInterests)
  const { pills, own: ownPills } = known ? v8DiscoverPills(interests, mine.data) : { pills: [] as Pill[], own: false }
  const [pick, setPick] = useState<string | null>(keptDiscoverPick)
  const chosen = pills.find((p) => p.id === pick) ?? pills[0] ?? null
  const choose = (id: string) => {
    rememberDiscoverPick(id)
    setPick(id)
  }
  const myNow = saved ?? (mine.data?.available ? mine.data : null)
  const myIds = new Set((myNow?.nodes ?? []).map((n) => n.id))
  const people = (creators.data?.rows ?? []).filter((c) => c.id !== me && !c.followedByMe)
  const fresh = people.filter((c) => c.isNewCreator).slice(0, 3)
  const suggestion = myNow ? (interests.find((i) => i.id !== chosen?.id && !myIds.has(i.id) && !i.topics.some((t) => myIds.has(t.id)) && i.sensitivity !== 'high') ?? null) : null
  const colours = V8_PILL_COLOURS[skin]
  // The member's own interests (For you's mix), in the order chosen.
  const ownInterests = ownPills ? pills.flatMap((p) => (p.interest ? [p.interest] : [])) : []
  const own = pills.length === 0 ? null : ownPills
  useEffect(() => {
    if (own !== null) onOwnInterests?.(own)
  }, [own, onOwnInterests])
  const scope: Scope | null = !chosen ? null : chosen.interest ? { kind: 'interest', interests: [chosen.interest] } : ownInterests.length > 0 ? { kind: 'mix', interests: ownInterests.slice(0, FOR_YOU_READS) } : { kind: 'feed', interests: [] }
  let dot = 0
  return (
    <div className="flex flex-col" data-testid="discover-blend" data-v8="discover" data-scope={scope?.kind}>
      <nav aria-label="Your interests" className="v8d-pills-nav">
        <ul className="v8d-pills no-scrollbar" data-testid="discover-pills">
          {pills.map((p) => {
            const on = chosen?.id === p.id
            const style = p.id === FOR_YOU ? undefined : ({ '--v8d-pc': colours[dot++ % colours.length] } as CSSProperties)
            return (
              <li key={p.id}>
                <button
                  type="button"
                  className="sp3-pill v8d-pill"
                  aria-pressed={on}
                  data-on={on ? 'true' : undefined}
                  data-dot={p.id === FOR_YOU ? undefined : ''}
                  style={style}
                  onClick={() => choose(p.id)}
                  data-testid={p.id === FOR_YOU ? 'discover-pill-for-you' : 'discover-pill'}
                >
                  {p.id === FOR_YOU && <Sparkles className="size-4" strokeWidth={2.2} aria-hidden="true" />}
                  {p.label}
                </button>
              </li>
            )
          })}
          {myInterests && mine.data?.available && pills.length > 0 && !ownPills && (
            <li>
              <Link to="/app/interests" className="sp3-pill v8d-pill" data-choose="" data-testid="discover-pill-choose">
                <Plus className="size-4" strokeWidth={2.4} aria-hidden="true" />
                Choose your interests
              </Link>
            </li>
          )}
        </ul>
      </nav>
      {scope && chosen && (
        <V8InterestScope
          key={chosen.id}
          scope={scope}
          scopeId={chosen.id}
          me={me}
          people={people}
          creatorRows={creators.error ? null : (creators.data?.rows ?? null)}
          creatorSource={creators.data?.source ?? null}
          mine={myNow}
          onSaved={setSaved}
          isFollowing={isFollowing}
          onFollow={onFollow}
          skin={skin}
          fresh={fresh}
        />
      )}
      {suggestion && <V8InterestLike interest={suggestion} me={me} mine={myNow} onSaved={setSaved} skin={skin} />}
      {interests.length > 0 && <V8BrowseInterests interests={interests} skin={skin} />}
    </div>
  )
}

type Pill = ReturnType<typeof discoverPills>[number]

/** What a pill shows: one interest, the member's interests together (For you), or the For you feed (no interests chosen). */
type Scope = { kind: 'interest' | 'mix' | 'feed'; interests: CatalogInterest[] }

function V8InterestScope({
  scope,
  scopeId,
  me,
  people,
  creatorRows,
  creatorSource,
  mine,
  onSaved,
  isFollowing,
  onFollow,
  skin,
  fresh,
}: {
  scope: Scope
  scopeId: string
  me: string | null
  people: Array<DiscoverPersonCard & { isNewCreator?: boolean }>
  /** app_discover_creators' rows as returned (null while loading or failed), for the hero's count. */
  creatorRows: DiscoverPersonCard[] | null
  creatorSource: 'creators' | 'people' | null
  mine: MyInterests | null
  onSaved: (m: MyInterests) => void
  isFollowing: (id: string, base: boolean) => boolean
  onFollow: (id: string) => (f: boolean) => void
  skin: V8Skin
  fresh: Array<DiscoverPersonCard & { isNewCreator?: boolean }>
}) {
  const api = useAppApi()
  const sources = scope.interests
  const ids = sources.map((i) => i.id).join(',')
  // One list per interest (the interest's Discover read), or the For you feed. A single interest's failure is the
  // scope's failure (its parts are left out); in For you's mix a failed interest only leaves its posts out.
  const posts = useLoad(
    async (): Promise<Post[][]> => {
      if (scope.kind === 'feed') return [(await api.discoverFeed()) ?? []]
      const read = (i: CatalogInterest) => discoverTopicPostsOf(api, { id: i.id, label: i.label, legacySlug: i.legacySlug, source: 'taxonomy' }).then((x) => x ?? [])
      if (scope.kind === 'interest') return [await read(sources[0])]
      return Promise.all(sources.map((i) => read(i).catch(() => [] as Post[])))
    },
    [api, scope.kind, ids],
    { cacheKey: `${CACHE}:v3:scope:${scopeId}${scope.kind === 'mix' ? `:${ids}` : ''}` },
  )
  const popular = useLoad(async () => (await api.ux13Topics?.popularPosts(null, SIGNATURE_PAGE)) ?? [], [api], { cacheKey: `${CACHE}:signature:popular:all` })
  const isBroken = useBrokenMedia()
  const lists = (posts.data ?? []).map((l) => l.filter((p) => p.author.id !== me))
  const list = interleave(lists)
  // The hero: the first interest (in the order chosen) whose posts have a picture that shows; else one of Popular's
  // posts in that interest with a picture; else the first interest's card without a picture.
  let heroInterest: CatalogInterest | null = sources[0] ?? null
  let hero: Post | null = null
  for (let i = 0; i < lists.length && !hero; i++) {
    const h = heroPost(lists[i], isBroken)
    if (h) (hero = h), (heroInterest = sources[i] ?? null)
  }
  const popularList = (popular.data ?? []).filter((p) => p.author.id !== me && !isBroken(p.id))
  if (!hero && heroInterest) hero = heroPost(popularList.filter((p) => postInInterests(p, [heroInterest!])), isBroken)
  // The count is app_discover_creators' own rows for the interest, exactly; hidden at 0, on failure or the fallback.
  const line = heroInterest ? creatorsLine(creatorRows, creatorSource, heroInterest, me) : null
  const inAny = (c: DiscoverPersonCard) => sources.some((i) => postsInInterest(c, i))
  const rail: Array<DiscoverPersonCard & { isNewCreator?: boolean }> = []
  const seen = new Set<string>()
  if (scope.kind !== 'feed') {
    for (const p of list) {
      if (seen.has(p.author.id)) continue
      seen.add(p.author.id)
      const card = people.find((c) => c.id === p.author.id)
      rail.push(card ?? ({ ...p.author, statement: null, statementSource: null, postingTopics: [], reason: 'new_to_explore', followedByMe: false, inMyClique: false } as DiscoverPersonCard))
    }
    for (const c of people) if (!seen.has(c.id) && inAny(c)) (seen.add(c.id), rail.push(c))
  } else {
    for (const c of people) if (!c.isNewCreator) rail.push(c)
  }
  const tiles = rail.slice(0, 10)
  const heroList = heroInterest ? (lists[sources.indexOf(heroInterest)] ?? []) : []
  const heroFaces = heroInterest ? rail.filter((c) => heroList.some((p) => p.author.id === c.id) || postsInInterest(c, heroInterest!)).slice(0, 3) : []
  // A creator tile's pictures: the scope's own posts (and, for the For you feed, Popular's), then their own posts read.
  const loaded = scope.kind === 'feed' ? [...list, ...(popular.data ?? [])] : list
  const grid = list.filter((p) => p.id !== hero?.id && !isBroken(p.id)).slice(0, 6)
  const one = scope.kind === 'interest' ? sources[0] : null
  const heroTitle = heroInterest?.label ?? 'For you'
  const kicker = heroInterest ? `Picked for you · ${heroInterest.label}` : 'Picked for you'
  // Trending: Popular's first four, kept to the scope's interests when at least two of them are known to be in them
  // (their topic, or one of the scope's own posts); otherwise this week's Popular as it is, titled as such.
  const ownIds = new Set(list.map((p) => p.id))
  const inScope = scope.kind === 'feed' ? [] : popularList.filter((p) => ownIds.has(p.id) || postInInterests(p, sources))
  const trendingIn = inScope.length >= 2
  const trendingTitle = trendingIn ? (scope.kind === 'mix' ? 'Trending in your interests' : `Trending in ${interestsTitle(sources)}`) : 'Trending this week'
  const postsTitle = scope.kind === 'feed' ? 'Posts for you' : `Posts in ${interestsTitle(sources)}`
  return (
    <>
      <section aria-label={scope.kind === 'interest' ? heroTitle : 'Picked for you'} className="v8d-hero-sec" data-testid="discover-hero-section">
        {posts.data === undefined && posts.error === null ? (
          <div className="v8d-hero" data-image="loading" aria-hidden="true" data-testid="discover-hero-loading" />
        ) : scope.kind === 'feed' && !hero ? null : (
          <V8InterestHero
            title={heroTitle}
            kicker={kicker}
            line={line}
            post={hero}
            to={heroInterest ? interestPath(heroInterest) : hero ? `/app/post/${hero.id}` : null}
            faces={heroInterest ? heroFaces : []}
            follow={heroInterest && mine ? <InterestFollow interest={heroInterest} mine={mine} onSaved={onSaved} look="hero" /> : null}
            skin={skin}
          />
        )}
      </section>
      {tiles.length > 0 && (
        <section aria-labelledby="sp3-creators" className="v8d-sec" data-testid="discover-creators-rail">
          <SectionHead
            id="sp3-creators"
            title="Creators to follow"
            sub={one ? `Creators in ${one.label}` : scope.kind === 'mix' ? 'Chosen by their work in your interests' : 'Creators you don’t follow yet'}
            subTestId="discover-creators-sub"
            seeAll={
              <Link to="/app/discover?tab=creators" replace className="v8d-lk" aria-label="See all creators" data-testid="discover-creators-see-all">
                See all
              </Link>
            }
          />
          <Scroller label={one ? `Creators in ${one.label}` : 'Creators to follow'} className="v8d-rail">
            {tiles.map((c, i) => (
              <V8CreatorCard
                key={c.id}
                creator={c}
                index={i}
                skin={skin}
                label={one ? one.label : (sources.find((s) => postsInInterest(c, s))?.label ?? c.postingTopics[0]?.label ?? null)}
                loaded={loaded}
                broken={isBroken}
                following={isFollowing(c.id, c.followedByMe)}
                onFollow={onFollow(c.id)}
              />
            ))}
          </Scroller>
        </section>
      )}
      {grid.length > 0 && (
        <section aria-labelledby="sp3-in" className="v8d-sec" data-testid="discover-interest-posts">
          <SectionHead
            id="sp3-in"
            title={postsTitle}
            seeAll={
              sources.length === 1 && (
                <Link to={interestPath(sources[0])} className="v8d-lk" aria-label={`See all posts in ${sources[0].label}`} data-testid="discover-posts-see-all">
                  See all
                </Link>
              )
            }
          />
          <V8Grid posts={grid} label={postsTitle} />
        </section>
      )}
      {fresh.length > 0 && (
        <section aria-labelledby="v8d-new" className="v8d-sec" data-testid="discover-new-creators">
          <SectionHead
            id="v8d-new"
            title="New creators to watch"
            seeAll={
              <Link to="/app/discover?tab=creators&creators=new" replace className="v8d-lk" aria-label="See all new creators" data-testid="discover-new-see-all">
                See all
              </Link>
            }
          />
          <ul className="v8d-new" role="list">
            {fresh.map((c, i) => (
              <li key={c.id}>
                <V8NewCreatorRow creator={c} index={i} skin={skin} />
              </li>
            ))}
          </ul>
        </section>
      )}
      <V8Trending title={trendingTitle} posts={trendingIn ? inScope : popularList} />
    </>
  )
}

/**
 * The hero. Light: a solid cobalt card with the picture inset at 24px corners, the interest's name huge beneath. Dark:
 * the picture full width, fading into the colour sampled from it. The kicker, the line the read gives ("N creators to
 * discover"), up to three of its creators' faces and Follow. Without a picture that shows: the same card without it.
 */
function V8InterestHero({ title, kicker, line, post, to, faces, follow, skin }: { title: string; kicker: string; line: string | null; post: Post | null; to: string | null; faces: MemberSummaryLike[]; follow: ReactNode; skin: V8Skin }) {
  if (!post) return <HeroBody title={title} kicker={kicker} line={line} post={null} to={to} faces={faces} follow={follow} skin={skin} src={null} onError={() => undefined} />
  return <Picture post={post}>{(src, onError) => <HeroBody title={title} kicker={kicker} line={line} post={post} to={to} faces={faces} follow={follow} skin={skin} src={src} onError={onError} />}</Picture>
}

type MemberSummaryLike = { id: string; username: string; displayName: string }

function HeroBody({ title, kicker, line, post, to, faces, follow, skin, src, onError }: { title: string; kicker: string; line: string | null; post: Post | null; to: string | null; faces: MemberSummaryLike[]; follow: ReactNode; skin: V8Skin; src: string | null; onError: () => void }) {
  const field = useV8Field({ id: post?.id ?? null, src, index: 0, skin })
  const body = (
    <>
      {post && (
        <span className="v8d-hero-media" aria-hidden="true">
          <Cover src={src} onError={onError} />
          <span className="v8d-hero-fade" />
        </span>
      )}
      <span className="v8d-hero-text">
        <FitTitle text={title} className="v8d-hero-name" testId="discover-hero-name" />
        {line && (
          <span className="v8d-hero-line" data-testid="discover-hero-line">
            {line}
          </span>
        )}
      </span>
    </>
  )
  return (
    <div className="v8d-hero" data-image={post ? 'post' : 'none'} data-post-id={post?.id} data-layout={skin} style={v8FieldStyle(field)} data-testid="discover-hero">
      <span className="v8d-kick" aria-hidden="true">
        <Sparkles className="size-3.5" strokeWidth={2.2} />
        {kicker}
      </span>
      {to ? (
        <Link to={to} state={to.startsWith('/app/post/') ? LINK_STATE : undefined} className="v8d-hero-link" aria-label={line ? `${title}, ${line}` : title} data-testid="discover-hero-link">
          {body}
        </Link>
      ) : (
        <div className="v8d-hero-link">{body}</div>
      )}
      {(faces.length > 0 || follow) && (
        <div className="v8d-hero-foot">
          {faces.length > 0 ? (
            <span className="v8d-stack" aria-hidden="true" data-testid="discover-hero-faces">
              {faces.map((f) => (
                <MemberAvatar key={f.id} member={f} size={34} />
              ))}
            </span>
          ) : (
            <span />
          )}
          {follow && <div className="v8d-hero-follow">{follow}</div>}
        </div>
      )}
    </div>
  )
}

/**
 * A creator to follow: a colour card, their best post's picture large (else their profile picture large on the colour),
 * Follow in white on it, their first name in capitals, the interest, and up to three more of their pictures.
 */
function V8CreatorCard({ creator: c, index, skin, label, loaded, broken, following, onFollow }: { creator: DiscoverPersonCard & { isNewCreator?: boolean }; index: number; skin: V8Skin; label: string | null; loaded: Post[]; broken: (postId: string) => boolean; following: boolean; onFollow: (f: boolean) => void }) {
  const api = useAppApi()
  const own = useLoad(async () => (await api.memberPostsOfKind?.(c.id, 'originals')) ?? [], [api, c.id], { cacheKey: `${CACHE}:v3:creator-posts:${c.id}` })
  const pictures = creatorMosaicPosts([...loaded, ...(own.data ?? [])], c.id, broken)
  const best = pictures[0] ?? null
  if (!best) return <CreatorCardBody c={c} index={index} skin={skin} label={label} best={null} works={[]} src={null} onError={() => undefined} following={following} onFollow={onFollow} />
  return (
    <Picture key={best.id} post={best}>
      {(src, onError) => <CreatorCardBody c={c} index={index} skin={skin} label={label} best={best} works={pictures.slice(1)} src={src} onError={onError} following={following} onFollow={onFollow} />}
    </Picture>
  )
}

function CreatorCardBody({ c, index, skin, label, best, works, src, onError, following, onFollow }: { c: DiscoverPersonCard; index: number; skin: V8Skin; label: string | null; best: Post | null; works: Post[]; src: string | null; onError: () => void; following: boolean; onFollow: (f: boolean) => void }) {
  // Light: the palette from its second colour (prototype LOUD[(i + 1) % 5]); dark: sampled from the picture.
  const field = useV8Field({ id: best?.id ?? null, src, index: index + 1, skin })
  const to = profilePath(c)
  const picture = best ? (
    <span className="v8d-cc-pic" data-testid="discover-creator-picture" data-post-id={best.id}>
      <Cover src={src} onError={onError} />
    </span>
  ) : (
    <span className="v8d-cc-pic" data-portrait="" data-testid="discover-creator-portrait">
      <MemberAvatar member={c} size={112} />
    </span>
  )
  const text = (
    <span className="v8d-cc-foot">
      <b className="v8d-cc-name">{firstName(c.displayName)}</b>
      {label && <span className="v8d-cc-label">{label}</span>}
    </span>
  )
  return (
    <div className="v8d-cc snap-start" style={v8FieldStyle(field)} data-testid="discover-creator" data-layout={best ? 'picture' : 'portrait'}>
      {to ? (
        <Link to={to} className="v8d-cc-link" aria-label={`Open ${c.displayName}`} data-testid="discover-creator-link">
          {picture}
          {text}
        </Link>
      ) : (
        <div className="v8d-cc-link">
          {picture}
          {text}
        </div>
      )}
      {works.length > 0 && (
        <span className="v8d-cc-works" aria-hidden="true" data-testid="discover-creator-works">
          {works.slice(0, 3).map((w) => (
            <Picture key={w.id} post={w}>
              {(wsrc, werr) => <Cover src={wsrc} onError={werr} testId="discover-creator-work" className="v8d-cc-work" />}
            </Picture>
          ))}
        </span>
      )}
      <div className="v8d-cc-follow">
        <FollowButton person={{ ...c, followedByMe: following }} source="discover" onChange={onFollow} look="v8-white" />
      </div>
    </div>
  )
}

/**
 * An interest you might like: two of its pictures (its own Discover read), its name huge, its description and Follow.
 * Without pictures, the card with the name alone.
 */
function V8InterestLike({ interest, me, mine, onSaved, skin }: { interest: CatalogInterest; me: string | null; mine: MyInterests | null; onSaved: (m: MyInterests) => void; skin: V8Skin }) {
  const api = useAppApi()
  const isBroken = useBrokenMedia()
  const posts = useLoad(async () => (await discoverTopicPostsOf(api, { id: interest.id, label: interest.label, legacySlug: interest.legacySlug, source: 'taxonomy' })) ?? [], [api, interest.id], {
    cacheKey: `${CACHE}:v8:like:${interest.id}`,
  })
  const pics = (posts.data ?? []).filter((p) => p.author.id !== me && hasPicture(p) && !isBroken(p.id)).slice(0, 2)
  return (
    <section aria-labelledby="sp3-interest" className="v8d-sec" data-testid="discover-interest">
      <SectionHead id="sp3-interest" title="An interest you might like" />
      {pics.length === 2 ? (
        <Picture post={pics[0]}>
          {(src, onError) => <LikeCard interest={interest} mine={mine} onSaved={onSaved} skin={skin} first={pics[0]} second={pics[1]} src={src} onError={onError} />}
        </Picture>
      ) : (
        <LikeCard interest={interest} mine={mine} onSaved={onSaved} skin={skin} first={null} second={null} src={null} onError={() => undefined} />
      )}
    </section>
  )
}

function LikeCard({ interest, mine, onSaved, skin, first, second, src, onError }: { interest: CatalogInterest; mine: MyInterests | null; onSaved: (m: MyInterests) => void; skin: V8Skin; first: Post | null; second: Post | null; src: string | null; onError: () => void }) {
  const field = useV8Field({ id: first?.id ?? null, src, index: 4, skin })
  return (
    <div className="v8d-like" data-photos={first ? '2' : '0'} style={v8FieldStyle(field)}>
      {first && second && (
        <span className="v8d-like-pics" aria-hidden="true">
          <span className="v8d-like-pic">
            <Cover src={src} onError={onError} testId="discover-interest-picture" />
          </span>
          <span className="v8d-like-pic">
            <Picture post={second}>{(s2, e2) => <Cover src={s2} onError={e2} testId="discover-interest-picture" />}</Picture>
          </span>
        </span>
      )}
      <div className="v8d-like-lab">
        <div className="min-w-0">
          <Link to={interestPath(interest)} className="v8d-like-name" data-testid="discover-interest-link" aria-label={interest.label}>
            <FitTitle text={interest.label} className="v8d-like-fit" />
          </Link>
          {interest.description && <p className="v8d-like-desc">{interest.description}</p>}
        </div>
        {mine && <InterestFollow interest={interest} mine={mine} onSaved={onSaved} look="compact" />}
      </div>
    </div>
  )
}

/** A new creator: their picture in a coloured ring, their name, their topic and "New creator" (the server's flag), two of their pictures. */
function V8NewCreatorRow({ creator: c, index, skin }: { creator: DiscoverPersonCard & { isNewCreator?: boolean }; index: number; skin: V8Skin }) {
  const api = useAppApi()
  const isBroken = useBrokenMedia()
  const own = useLoad(async () => (await api.memberPostsOfKind?.(c.id, 'originals')) ?? [], [api, c.id], { cacheKey: `${CACHE}:v3:creator-posts:${c.id}` })
  const thumbs = creatorMosaicPosts(own.data ?? [], c.id, isBroken).slice(0, 2)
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
          {topic ? `${topic} · ` : ''}
          <span data-testid="new-creator">New creator</span>
        </span>
      </span>
      {thumbs.length > 0 && (
        <span className="v8d-row-thumbs" aria-hidden="true">
          {thumbs.map((t) => (
            <Picture key={t.id} post={t}>
              {(s, e) => <Cover src={s} onError={e} testId="discover-new-thumb" className="v8d-row-thumb" />}
            </Picture>
          ))}
        </span>
      )}
    </>
  )
  return to ? (
    <Link to={to} className="v8d-row" data-testid="creator-row">
      {body}
    </Link>
  ) : (
    <div className="v8d-row" data-testid="creator-row">
      {body}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Trending: the first four of the posts given (Popular, as the server ranks it, kept to the scope's interests where the
// reads say so), ranked 1 to 4; See all opens Popular. Nothing while Popular loads, fails or is empty.

export function V8Trending({ title, posts }: { title: string; posts: Post[] }) {
  const top = posts.slice(0, 4)
  if (top.length === 0) return null
  return (
    <section aria-labelledby="v8d-trend" className="v8d-sec" data-testid="discover-trending">
      <SectionHead
        id="v8d-trend"
        title={title}
        seeAll={
          <Link to="/app/discover/popular" className="v8d-lk" aria-label="See all popular posts" data-testid="discover-trending-see-all">
            See all
          </Link>
        }
      />
      <V8Grid posts={top} label={title} ranked start={2} testId="discover-trending-grid" />
    </section>
  )
}

// ---------------------------------------------------------------------------
// Browse interests: the catalog's interests as colour tiles (the same catalog read), each opening its interest page;
// See all opens every interest (Discover's Topics view). Replaces the detached Posts / Topics / Creators control.

/** An interest as a colour tile: a tag, its name in Archivo capitals (fitted), its description (else its topic count). */
export function V8InterestTile({ interest: i, index, skin, className, testId }: { interest: CatalogInterest; index: number; skin: V8Skin; className?: string; testId: string }) {
  return (
    <Link to={interestPath(i)} className={`v8d-it v8-press ${className ?? ''}`} style={v8FieldStyle(paletteField(index + 1, skin))} data-testid={testId}>
      <Tag className="v8d-it-tag" strokeWidth={2.2} aria-hidden="true" />
      <FitTitle text={i.label} className="v8d-it-name" />
      <span className="v8d-it-desc">{i.description || `${i.topics.length} ${i.topics.length === 1 ? 'topic' : 'topics'}`}</span>
    </Link>
  )
}

/** Every interest, two columns of colour tiles (Discover's All interests screen, from Browse interests' See all). */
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

function V8BrowseInterests({ interests, skin }: { interests: CatalogInterest[]; skin: V8Skin }) {
  const shown = interests.filter((i) => i.sensitivity !== 'high').slice(0, 10)
  if (shown.length === 0) return null
  return (
    <section aria-labelledby="v8d-browse" className="v8d-sec" data-testid="discover-browse-interests">
      <SectionHead
        id="v8d-browse"
        title="Browse interests"
        sub="Every interest on Splitpost"
        seeAll={
          <Link to="/app/discover?tab=topics" replace className="v8d-lk" aria-label="See all interests" data-testid="discover-interests-see-all">
            See all
          </Link>
        }
      />
      <Scroller label="Browse interests" className="v8d-rail">
        {shown.map((i, n) => (
          <V8InterestTile key={i.id} interest={i} index={n} skin={skin} className="snap-start" testId="discover-browse-interest" />
        ))}
      </Scroller>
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

export function V8SearchResults({ q, cacheKey }: { q: string; cacheKey: string }) {
  const api = useAppApi()
  const results = useLoad(async () => (await api.ux13Topics?.searchAll(q)) ?? null, [api, q], { cacheKey })
  useKeptGridScroll(`discover-search:${q}`, results.data !== undefined)
  const [filter, setFilter] = useState<SearchFilter>('all')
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
  const [sort, setSort] = useState<TopicSort>('top')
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
  const authors: MemberSummaryLike[] = []
  for (const p of list) if (p.author.id !== me && !authors.some((a) => a.id === p.author.id)) authors.push(p.author)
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
        <Picture post={hero}>{(src, onError) => <TopicHero interest={interest} topic={topic} title={title} blurb={blurb} post={hero} src={src} onError={onError} skin={skin} myInterests={myInterests} node={node} />}</Picture>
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
      {authors.length > 0 && (
        <section aria-labelledby="v8d-t-creators" className="v8d-sec" data-testid="v8-interest-creators">
          <SectionHead id="v8d-t-creators" title="Creators" />
          <Scroller label={`Creators in ${title}`} className="v8d-rail v8d-faces">
            {authors.slice(0, 12).map((a, i) => {
              const ring = skin === 'light' ? paletteField(i, 'light').field : paletteField(i, 'dark').field
              const to = profilePath(a)
              const inner = (
                <>
                  <span className="v8d-ring v8d-ring-big" style={{ '--v8d-ring': ring } as CSSProperties} aria-hidden="true">
                    <MemberAvatar member={a} size={76} />
                  </span>
                  <span className="v8d-face-name">{firstName(a.displayName)}</span>
                </>
              )
              return to ? (
                <Link key={a.id} to={to} className="v8d-face snap-start" aria-label={a.displayName} data-testid="v8-interest-creator">
                  {inner}
                </Link>
              ) : (
                <span key={a.id} className="v8d-face snap-start" data-testid="v8-interest-creator">
                  {inner}
                </span>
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
              <V8Grid posts={shown} label={`Posts in ${title}`} start={1} testId="v8-interest-grid" />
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

function TopicHero({ interest, topic, title, blurb, post, src, onError, skin, myInterests, node }: { interest: CatalogInterest; topic: { id: string; label: string } | null; title: string; blurb: string; post: Post | null; src: string | null; onError: () => void; skin: V8Skin; myInterests: boolean; node: string }) {
  const field = useV8Field({ id: post?.id ?? null, src, index: 0, skin })
  return (
    <header className="v8d-thero" data-image={post && src ? 'post' : 'none'} data-post-id={post?.id} style={v8FieldStyle(field)} data-testid="v8-topic-hero">
      {post && (
        <span className="v8d-thero-media" aria-hidden="true">
          <Cover src={src} onError={onError} testId="v8-topic-cover" />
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

