import clsx from 'clsx'
import { useEffect, useRef, useState, useSyncExternalStore, type MouseEvent, type ReactNode } from 'react'
import { Link, NavLink } from 'react-router-dom'
import { ChevronDown, Play } from 'lucide-react'
import type { MemberSummary, Post, PostReactionInfo, ReactionOriginal, VideoLinks } from './api'
import { useAppApi } from './AppApiContext'
import { MemberAvatar } from './components'
import { PhotoThumb } from './media'
import { VideoThumb } from './video'
import { VideoPlaceholder } from './videoPlaceholder'
import { takesPath } from './reactions'
import { useTakePieces } from './takeSequenceView'

/**
 * Premium redesign, PR A (design_v3; founder-approved concepts, round 6, Dec 24, 2026): the pieces of the new look for
 * the app shell and Home. Styles in designV3.css. Only rendered while design_v3 is on; off, nothing here is used.
 *
 * - SplitShape: the two-tone split (cobalt above, seafoam below, on the logo's 14 degree diagonal, no seam). The one
 *   place it appears is the + Create button (CreateSplit); a tiny glyph marks Connection Points and the 50/50 label.
 * - TabBar: the floating glass tab bar (Home, Discover, + Create, My Split, Profile).
 * - TodayTitle: the date eyebrow and the large "Today", which hands over to a compact title in the header on scroll.
 * - CliqueCapsule: "Your Clique" folded into one capsule (stacked pictures, "N new"), opening to the existing strip.
 * - groupReactions and ReactionsRail: reactions from the member's Clique and follows to one original, gathered.
 */

/** tan(14 degrees): the logo's diagonal. */
const T14 = Math.tan((14 * Math.PI) / 180)

let splitIds = 0

/** The two-tone split: cobalt above, seafoam below, meeting on the logo's -14 degree diagonal (rising left to right). */
export function SplitShape({ size, className }: { size: number; className?: string }) {
  const [id] = useState(() => `sp3-split-${++splitIds}`)
  const w = size
  const h = size
  const y0 = h / 2 + (T14 * w) / 2
  const y1 = h / 2 - (T14 * w) / 2
  return (
    <svg className={clsx('sp3-split block flex-none', className)} width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden="true" focusable="false" data-testid="split-shape">
      <defs>
        <clipPath id={id}>
          <rect width={w} height={h} rx={h / 2} />
        </clipPath>
      </defs>
      <g clipPath={`url(#${id})`}>
        <rect width={w} height={h} fill="var(--sp3-split-bottom, #a8d9cf)" />
        <polygon points={`-1,-1 ${w + 1},-1 ${w + 1},${y1.toFixed(2)} -1,${y0.toFixed(2)}`} fill="var(--sp3-split-top, #2447a6)" />
      </g>
    </svg>
  )
}

/** The tiny split glyph (8px) beside Connection Points and the 50/50 label. */
export function SplitGlyph({ size = 8 }: { size?: number }) {
  return <SplitShape size={size} className="sp3-glyph" />
}

// ---------------------------------------------------------------------------
// The compact title: Home's large "Today" tells the header when it has scrolled away.

let compact = false
const compactListeners = new Set<() => void>()
function setCompact(next: boolean) {
  if (compact === next) return
  compact = next
  for (const l of compactListeners) l()
}

/** Whether the page's large title has scrolled out of view (the header then shows its compact title). */
export function useCompactTitle(): boolean {
  return useSyncExternalStore(
    (l) => {
      compactListeners.add(l)
      return () => void compactListeners.delete(l)
    },
    () => compact,
    () => false,
  )
}

/** "Thursday 24 December": the member's own day, in their language's order. */
export function todayEyebrow(now: Date, locale?: string): string {
  try {
    return new Intl.DateTimeFormat(locale ?? 'en-GB', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
    }).format(now)
  } catch {
    return now.toDateString()
  }
}

/** Home's date eyebrow and large title. The title is the page's heading (h1). */
export function TodayTitle({ now = new Date() }: { now?: Date }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = ref.current
    if (!el || typeof IntersectionObserver === 'undefined') return
    // The title counts as gone once its bottom passes under the sticky header (about 56px).
    const io = new IntersectionObserver((es) => setCompact(es.some((e) => !e.isIntersecting && e.boundingClientRect.top < 0)), { rootMargin: '-56px 0px 0px 0px' })
    io.observe(el)
    return () => {
      io.disconnect()
      setCompact(false)
    }
  }, [])
  return (
    <div ref={ref} className="sp3-today" data-testid="today-title">
      <p className="sp3-eyebrow" data-testid="today-eyebrow">
        {todayEyebrow(now)}
      </p>
      <h1 className="sp3-title">Today</h1>
    </div>
  )
}

// ---------------------------------------------------------------------------
// The floating tab bar.

/**
 * My Split's glyph in the tab bar, path for path from the approved concept (round 6, tabbar-detail): a ring split by
 * its upright and one spoke to the lower right. Replaces the shell's rounded-square split only under design_v3.
 */
export function SplitRingIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false" data-testid="tab-split-ring">
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 3.5v17" />
      <path d="M12 12l6 6" />
    </svg>
  )
}

/** The tab bar's own glyphs, where the concept differs from the shell's (NavIcons). */
const TAB_ICONS: Record<string, () => ReactNode> = { '/app/split': SplitRingIcon }

export type TabItem = {
  to: string
  label: string
  icon: () => ReactNode
  end?: boolean
  tour?: string
}

export function TabBar<I extends TabItem>({
  items,
  lit,
  onClick,
  hidden,
}: {
  items: readonly I[]
  /** Whether a destination is lit (current, or Profile for the account page). */
  lit: (item: I, isActive: boolean) => boolean
  onClick: (to: string) => ((e: MouseEvent<HTMLAnchorElement>) => void) | undefined
  hidden?: boolean
}) {
  return (
    <nav aria-label="Main" hidden={hidden} className="sp3-tabbar" data-testid="member-bar" data-design="v3">
      {items.map((item) =>
        item.to === '/app/new' ? (
          <NavLink key={item.to} to={item.to} data-tour={item.tour} onClick={onClick(item.to)} className="sp3-create" title={item.label} data-testid="tab-create">
            <SplitShape size={52} />
            <span className="sp3-create-plus" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeLinecap="round">
                <path d="M12 5v14M5 12h14" />
              </svg>
            </span>
            <span className="sr-only">{item.label}</span>
          </NavLink>
        ) : (
          <NavLink key={item.to} to={item.to} end={item.end} data-tour={item.tour} onClick={onClick(item.to)} className={({ isActive }) => clsx('sp3-tab', lit(item, isActive) && 'is-lit')}>
            {(TAB_ICONS[item.to] ?? item.icon)()}
            <span>{item.label}</span>
          </NavLink>
        ),
      )}
    </nav>
  )
}

// ---------------------------------------------------------------------------
// Your Clique, folded into one capsule.

export type CapsuleMember = MemberSummary & { unseenCount: number }

/** "9+" above nine (the server caps counts at 10, meaning more than 9). */
const capped = (n: number) => (n > 9 ? '9+' : String(n))

export function CliqueCapsule({ members, strip, samples }: { members: CapsuleMember[]; strip: ReactNode; samples?: ReadonlySet<string> }) {
  const [open, setOpen] = useState(false)
  const fresh = members.filter((m) => m.unseenCount > 0)
  const total = fresh.reduce((n, m) => n + m.unseenCount, 0)
  // Those with something new first, then the rest, as the strip orders them.
  const faces = [...fresh, ...members.filter((m) => m.unseenCount === 0)].slice(0, 4)
  const line = members.length === 0 ? 'Add the creators you support most' : total > 0 ? `${capped(total)} new ${total === 1 ? 'post' : 'posts'}` : 'You’re all caught up'
  if (members.length === 0)
    return (
      <Link to="/app/clique" className="sp3-capsule" data-testid="clique-capsule" data-open="false">
        <span className="sp3-capsule-text">
          <b>Your Clique</b>
          <span>{line}</span>
        </span>
      </Link>
    )
  const said = `Your Clique, ${members.length} ${members.length === 1 ? 'creator' : 'creators'}, ${total > 0 ? `${total > 9 ? 'more than 9' : total} new ${total === 1 ? 'post' : 'posts'}` : 'all caught up'}`
  return (
    <div data-testid="clique-capsule-wrap">
      <button
        type="button"
        className="sp3-capsule"
        aria-expanded={open}
        aria-controls={open ? 'sp3-clique-open' : undefined}
        aria-label={said}
        onClick={() => setOpen((o) => !o)}
        data-testid="clique-capsule"
        data-open={open ? 'true' : 'false'}
      >
        <span className="sp3-stack" aria-hidden="true" data-testid="clique-capsule-faces">
          {faces.map((m) => (
            <MemberAvatar key={m.id} member={m} size={30} ring="none" />
          ))}
        </span>
        <span className="sp3-capsule-text" aria-hidden="true">
          <b>Your Clique</b>
          <span>{line}</span>
        </span>
        {total > 0 && (
          <span className="sp3-count" aria-hidden="true" data-testid="clique-capsule-count">
            {capped(total)}
          </span>
        )}
        <ChevronDown className="sp3-chevron" aria-hidden="true" />
      </button>
      {open && (
        <div id="sp3-clique-open" className="sp3-capsule-open" data-testid="clique-capsule-open" data-samples={samples && samples.size > 0 ? 'true' : undefined}>
          {strip}
        </div>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// The reactions rail.

export type ReactionGroup = {
  original: ReactionOriginal
  /** The reactions, in the feed's order (newest activity first). */
  posts: Post[]
  /** How many different people reacted. */
  people: number
  /** Every one of them is in the member's Clique. */
  allClique: boolean
  /** The original is the member's own post. */
  own: boolean
}

/**
 * Gathers the reactions on a loaded Home page that answer the same original: two or more different people the member
 * follows (or has in their Clique) reacting to one post make one group, shown where the first of them would have been.
 * Never the member's own reactions, never a labelled suggestion, never a reaction whose original is not live. Pure.
 */
export function groupReactions(posts: readonly Post[], info: ReadonlyMap<string, PostReactionInfo | null>, memberId: string | undefined): { at: Map<string, ReactionGroup>; grouped: Set<string> } {
  const byOriginal = new Map<string, { original: ReactionOriginal; posts: Post[] }>()
  for (const p of posts) {
    if (p.isMine || p.suggestion || (memberId && p.author.id === memberId)) continue
    const r = info.get(p.id)?.reaction
    if (!r || r.state !== 'available' || !r.original) continue
    const g = byOriginal.get(r.original.id)
    if (g) g.posts.push(p)
    else byOriginal.set(r.original.id, { original: r.original, posts: [p] })
  }
  const at = new Map<string, ReactionGroup>()
  const grouped = new Set<string>()
  for (const { original, posts: members } of byOriginal.values()) {
    const people = new Set(members.map((p) => p.author.id)).size
    if (members.length < 2 || people < 2) continue
    at.set(members[0].id, {
      original,
      posts: members,
      people,
      allClique: members.every((p) => p.authorInMyClique),
      own: !!memberId && original.author.id === memberId,
    })
    for (const p of members) grouped.add(p.id)
  }
  return { at, grouped }
}

const noun = (o: ReactionOriginal) => (o.media?.kind === 'video' ? 'video' : o.media?.kind === 'photo' ? 'photo' : 'post')
const firstName = (name: string) => name.trim().split(/\s+/)[0] || name

/** "0:24": minutes and seconds. */
export function clockOf(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

/** The rail's heading: "Reactions to Leo's photo", or "your photo" when the original is the member's own. */
export function railTitle(g: Pick<ReactionGroup, 'original' | 'own'>): string {
  return `Reactions to ${g.own ? 'your' : `${firstName(g.original.author.displayName)}’s`} ${noun(g.original)}`
}
export function railSubtitle(g: Pick<ReactionGroup, 'people' | 'allClique'>): string {
  return `${g.people} people ${g.allClique ? 'from your Clique' : 'you follow'}`
}

export function ReactionsRail({ group }: { group: ReactionGroup }) {
  const { original } = group
  const thumb = {
    id: original.id,
    media: original.media,
    author: original.author,
  } as Post
  const title = railTitle(group)
  return (
    <section className="sp3-rail" aria-label={title} data-testid="reactions-rail" data-original={original.id} data-count={group.posts.length}>
      <div className="sp3-rail-head">
        <Link
          to={`/app/post/${original.id}`}
          className="sp3-rail-original sp3-focus"
          aria-label={`Open ${group.own ? 'your' : `${original.author.displayName}’s`} original ${noun(original)}`}
          data-testid="reactions-rail-original"
        >
          {original.media?.kind === 'photo' ? (
            <PhotoThumb post={thumb} />
          ) : original.media?.kind === 'video' ? (
            <VideoThumb post={thumb} />
          ) : (
            <span className="absolute inset-0 grid place-items-center">
              <MemberAvatar member={original.author} size={28} />
            </span>
          )}
        </Link>
        <div className="sp3-rail-title">
          <h2>{title}</h2>
          <p>{railSubtitle(group)}</p>
        </div>
        <Link to={takesPath(original.id)} className="sp3-link" aria-label={`View ${title.charAt(0).toLowerCase()}${title.slice(1)}`} data-testid="reactions-rail-view">
          View
        </Link>
      </div>
      <ul className="sp3-rail-list" data-testid="reactions-rail-list">
        {group.posts.map((p) => (
          <li key={p.id}>
            <RailTile post={p} />
          </li>
        ))}
      </ul>
    </section>
  )
}

/** The take's first clip and how long it plays, for a reaction recorded in pieces (no media of its own). */
function useTakeClip(post: Post): {
  poster: string | null
  durationMs: number | null
} {
  const api = useAppApi()
  const pieces = useTakePieces(post.id, !post.media)
  const clips = pieces?.filter((x) => x.clip) ?? []
  const first = clips[0]
  const [links, setLinks] = useState<Record<string, VideoLinks> | null>(null)
  const want = !post.media && !!first
  useEffect(() => {
    if (!want) return
    let live = true
    ;(api.takeClipLinks?.([post.id]) ?? Promise.resolve({})).then(
      (l) => live && setLinks(l),
      () => live && setLinks({}),
    )
    return () => {
      live = false
    }
  }, [api, post.id, want])
  const total = clips.reduce((n, x) => n + (x.durationMs ?? 0), 0)
  return {
    poster: first ? (links?.[`${post.id}:${first.position}`]?.poster ?? null) : null,
    durationMs: total > 0 ? total : null,
  }
}

function RailTile({ post }: { post: Post }) {
  const clip = useTakeClip(post)
  const durationMs = post.media?.kind === 'video' ? post.media.durationMs : clip.durationMs
  const video = post.media?.kind === 'video' || clip.durationMs !== null
  const name = firstName(post.author.displayName)
  const label = `${post.author.displayName}’s reaction${durationMs ? `, ${clockOf(durationMs)}` : ''}`
  return (
    <Link to={`/app/post/${post.id}`} className="sp3-tile" aria-label={label} data-testid="reactions-rail-tile" data-post-id={post.id}>
      <span className="sp3-tile-media" aria-hidden="true">
        {post.media?.kind === 'video' ? (
          <VideoThumb post={post} />
        ) : post.media?.kind === 'photo' ? (
          <PhotoThumb post={post} />
        ) : clip.poster ? (
          <img src={clip.poster} alt="" loading="lazy" decoding="async" className="absolute inset-0 h-full w-full object-cover" />
        ) : video ? (
          <span className="absolute inset-0">
            <VideoPlaceholder testId="rail-tile-placeholder" />
          </span>
        ) : (
          <span className="absolute inset-0 grid place-items-center p-3 text-center text-meta leading-snug text-text-secondary">
            <span className="line-clamp-5">{post.body || ' '}</span>
          </span>
        )}
        {/* A video post's tile (VideoThumb) has its own duration badge; a recorded take's poster takes ours. */}
        {video && (
          <span className="sp3-tile-play">
            <Play className="size-4 fill-current" />
          </span>
        )}
        {durationMs && post.media?.kind !== 'video' ? <span className="sp3-tile-dur">{clockOf(durationMs)}</span> : null}
      </span>
      <span className="sp3-tile-name" aria-hidden="true">
        <MemberAvatar member={post.author} size={20} ring="none" />
        {name}
      </span>
    </Link>
  )
}
