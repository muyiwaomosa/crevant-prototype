import clsx from 'clsx'
import { useId, useState } from 'react'
import { Link } from 'react-router-dom'
import type { Post } from './api'
import { useMaybeMyProfile } from './AppApiContext'
import { PictureAvatar, useAvatarUrl } from './avatars'
import { MemberAvatar } from './components'
import { V2Icons } from './designV2Icons'
import { PhotoThumb } from './media'
import { OFFICIAL_AVATAR, useIsOfficial } from './officialContext'
import type { ReactionRail } from './reactionRail'
import { takesPath } from './reactions'
import { SAMPLE_LABEL_SUFFIX } from './sampleCreators'
import type { StripMember } from './ux13Layout'
import { VideoThumb } from './video'

const firstName = (name: string) => name.trim().split(/\s+/)[0] || name

/** Home's title (design v6): the date, then "Today". */
export function HomeTitle({ now = new Date() }: { now?: Date }) {
  const day = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }).format(now).replace(',', '')
  return (
    <header className="px-1 pb-4 pt-1">
      <p className="text-meta font-semibold uppercase leading-[18px] tracking-[0.04em] text-sp-muted" data-testid="home-date">
        {day}
      </p>
      <h1 className="text-display leading-[41px] text-ink-900">Today</h1>
    </header>
  )
}

/** "New from Theo", or "New from Theo +2" for three people: short enough for the narrowest phone. */
export function newFrom(names: string[]): string {
  if (names.length === 0) return 'All caught up'
  return `New from ${names[0]}${names.length > 1 ? ` +${names.length - 1}` : ''}`
}

const OPEN_KEY = 'splitpost.home.clique-open'
function readOpen(): boolean {
  try {
    return window.sessionStorage.getItem(OPEN_KEY) === '1'
  } catch {
    return false
  }
}

/**
 * Your Clique (design v6): one quiet capsule that says who has something new, and opens in place into portraits. Each
 * portrait opens that member's catch-up, as the Clique row did; the same members in the same order.
 */
export function CliqueCapsule({ clique, samples }: { clique: StripMember[]; samples: ReadonlySet<string> }) {
  const [open, setOpen] = useState(readOpen)
  const panel = useId()
  if (clique.length === 0)
    return (
      <section aria-labelledby="clique-title" className="mb-4 rounded-card bg-card p-4 shadow-card" data-testid="clique-row" data-tour="clique-row" data-layout="v2">
        <h2 id="clique-title" className="text-body font-semibold text-ink-900">
          Your Clique
        </h2>
        <p className="mt-1 max-w-[40ch] text-meta leading-[1.45] text-sp-muted" data-testid="clique-hint">
          Your Clique is the few creators you never want to miss. Add them from any profile.
        </p>
        <Link to="/app/clique" className="-mb-2 inline-flex min-h-11 items-center text-body font-semibold text-sp-link hover:underline" data-testid="clique-edit">
          Add to Clique
        </Link>
      </section>
    )
  const fresh = clique.filter((c) => c.unseenCount > 0)
  const total = fresh.reduce((n, c) => n + c.unseenCount, 0)
  // The server caps each member's count at 10, meaning more than 9.
  const count = `${total}${fresh.some((c) => c.unseenCount > 9) ? '+' : ''}`
  const toggle = () =>
    setOpen((was) => {
      try {
        window.sessionStorage.setItem(OPEN_KEY, was ? '0' : '1')
      } catch {
        // Private mode: it simply starts closed next time.
      }
      return !was
    })
  return (
    <section
      aria-labelledby="clique-title"
      className={clsx('mb-4 bg-card shadow-card', open ? 'rounded-card' : 'rounded-[30px]')}
      data-testid="clique-row"
      data-tour="clique-row"
      data-layout="v2"
    >
      <h2 id="clique-title">
        <button
          type="button"
          onClick={toggle}
          aria-expanded={open}
          aria-controls={open ? panel : undefined}
          className="flex min-h-[60px] w-full items-center gap-3 rounded-[30px] py-2 pl-3 pr-4 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500"
          data-testid="clique-toggle"
        >
          <span className="flex shrink-0 pl-[2px]" aria-hidden="true">
            {clique.slice(0, 4).map((c, i) => (
              <span key={c.id} className={clsx('rounded-full ring-2 ring-card', i > 0 && '-ml-[9px]', i > 1 && 'max-[359px]:hidden')}>
                <MemberAvatar member={c} size={30} />
              </span>
            ))}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-body font-semibold leading-5 text-ink-900">Your Clique</span>
            <span className="block truncate text-meta font-medium leading-[18px] text-sp-muted" data-testid="clique-summary">
              {newFrom(fresh.map((c) => firstName(c.displayName)))}
            </span>
          </span>
          {total > 0 && (
            <span className="grid h-6 min-w-6 shrink-0 place-items-center rounded-full bg-sp-secondary px-1.5 text-meta font-bold leading-none tabular-nums text-ink-900" data-testid="clique-count">
              {count}
              <span className="sr-only"> new {total === 1 ? 'post' : 'posts'}</span>
            </span>
          )}
          <V2Icons.chevron className={clsx('size-5 shrink-0 text-ink-600 transition-transform duration-200 ease-out motion-reduce:transition-none', open && 'rotate-180')} />
        </button>
      </h2>
      {open && (
        <div id={panel} className="pb-2 motion-safe:animate-fade" data-testid="clique-panel">
          {/* The top padding leaves room for the new-post dots inside the scroller. */}
          <ul className="no-scrollbar relative flex gap-2.5 overflow-x-auto px-4 pb-1 pt-1.5 [scrollbar-width:none]">
            {clique.map((c) => {
              const isNew = c.unseenCount > 0
              const n = c.unseenCount > 9 ? 'more than 9' : String(c.unseenCount)
              return (
                <li key={c.id} className="shrink-0">
                  <Link
                    to={`/app/catch-up/${c.username}`}
                    data-unseen={isNew ? 'true' : 'false'}
                    className="group relative block w-[76px] rounded-[20px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500"
                    data-testid="clique-portrait"
                  >
                    <Portrait id={c.id} name={c.displayName} />
                    {isNew && <span aria-hidden="true" data-testid="unseen-dot" className="absolute -right-1 -top-1 size-3.5 rounded-full border-2 border-card bg-sp-secondary" />}
                    <span aria-hidden="true" className="mt-1.5 block truncate text-center text-meta font-medium leading-[18px] text-ink-900">
                      {firstName(c.displayName)}
                    </span>
                    <span className="sr-only">
                      {c.displayName}
                      {samples.has(c.id) ? SAMPLE_LABEL_SUFFIX : ''}
                      {isNew ? ` has ${n} new ${c.unseenCount === 1 ? 'post' : 'posts'}` : ' has nothing new'}
                    </span>
                  </Link>
                </li>
              )
            })}
          </ul>
          <Link to="/app/clique" className="ml-4 inline-flex min-h-11 items-center text-body font-semibold text-sp-link hover:underline" data-testid="clique-edit">
            Edit Clique
          </Link>
        </div>
      )}
    </section>
  )
}

/** A member's picture as a tall portrait; without one, their initials on the same tint as everywhere else. */
function Portrait({ id, name }: { id: string; name: string }) {
  const url = useAvatarUrl(id)
  const official = useIsOfficial(id)
  const src = official ? OFFICIAL_AVATAR : url
  const [failed, setFailed] = useState<string | null>(null)
  return (
    <span aria-hidden="true" className="relative block h-[100px] w-[76px] overflow-hidden rounded-[20px] bg-sp-topic-chip">
      {src && failed !== src ? (
        <img key={src} src={src} alt="" loading="lazy" decoding="async" onError={() => setFailed(src)} className="size-full object-cover transition-transform duration-300 ease-out motion-safe:group-hover:scale-105" />
      ) : (
        <span className="grid size-full place-items-center">
          <PictureAvatar id={id} name={name} size={48} />
        </span>
      )}
    </span>
  )
}

/**
 * Several Clique reactions to one post (design v6): the original is a small picture in the heading and the reactions
 * are the content. A tile opens the reaction; the picture opens the original; View opens every take on it.
 */
export function ReactionsRail({ rail }: { rail: ReactionRail }) {
  const me = useMaybeMyProfile()?.profile.id
  const title = useId()
  const { original, takes } = rail
  const kind = original.media?.kind ?? 'post'
  const whose = original.author.id === me ? 'your' : `${firstName(original.author.displayName)}'s`
  const people = new Set(takes.map((t) => t.author.id)).size
  return (
    <section aria-labelledby={title} className="py-1" data-testid="reactions-rail" data-original-id={original.id}>
      <div className="flex items-center gap-3 px-1">
        {original.media && (
          <Link
            to={`/app/post/${original.id}`}
            aria-label={`Original post by ${original.author.displayName}`}
            className="relative block size-10 shrink-0 overflow-hidden rounded-[10px] bg-ink-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 [&_[data-testid=video-thumb-badge]]:hidden"
            data-testid="rail-original"
          >
            <Thumb post={{ id: original.id, media: original.media } as Post} />
          </Link>
        )}
        <div className="min-w-0 flex-1">
          <h2 id={title} className="truncate text-subhead font-bold leading-[22px] tracking-[-0.01em] text-ink-900">
            Reactions to {whose} {kind}
          </h2>
          <p className="text-meta font-medium leading-[18px] text-sp-muted">{people} people from your Clique</p>
        </div>
        <Link to={takesPath(original.id)} className="inline-flex min-h-11 shrink-0 items-center px-1 text-body font-semibold text-sp-link hover:underline" data-testid="rail-view">
          View<span className="sr-only"> all takes on this post</span>
        </Link>
      </div>
      {/* Edge to edge, so the last tile runs off the screen and shows there is more. */}
      <ul className="no-scrollbar relative -mx-4 mt-2.5 flex snap-x scroll-px-4 gap-2.5 overflow-x-auto px-4 pb-1 [scrollbar-width:none] desk:mx-0 desk:scroll-px-0 desk:px-0">
        {takes.map((t) => (
          <li key={t.id} className="w-32 shrink-0 snap-start">
            <Link
              to={`/app/post/${t.id}`}
              className="group block rounded-[20px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500"
              data-testid="rail-tile"
            >
              <span className={clsx('relative block h-[172px] overflow-hidden rounded-[20px]', t.media ? 'bg-ink-100' : 'bg-card ring-1 ring-inset ring-hairline')}>
                {t.media ? (
                  <Thumb post={t} />
                ) : (
                  <span className="block p-3.5 text-body font-semibold leading-[1.35] tracking-[-0.01em] text-ink-900">
                    <span className="line-clamp-7 break-words">{t.body}</span>
                  </span>
                )}
                {t.media?.kind === 'video' && (
                  <span aria-hidden="true" className="absolute left-1/2 top-1/2 grid size-9 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-black/45 text-white backdrop-blur-sm">
                    <V2Icons.play className="size-4" />
                  </span>
                )}
              </span>
              <span className="mt-2 flex items-center gap-1.5">
                <MemberAvatar member={t.author} size={20} />
                <span aria-hidden="true" className="min-w-0 truncate text-meta font-medium leading-5 text-ink-900 group-hover:underline">
                  {firstName(t.author.displayName)}
                </span>
                <span className="sr-only">{`${t.author.displayName}'s reaction${t.media && t.body ? `: ${t.body}` : ''}`}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}

function Thumb({ post }: { post: Post }) {
  return post.media?.kind === 'video' ? <VideoThumb post={post} /> : <PhotoThumb post={post} />
}
