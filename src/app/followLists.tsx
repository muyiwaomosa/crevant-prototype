import { useEffect, useRef, useState } from 'react'
import clsx from 'clsx'
import { Link, useParams } from 'react-router-dom'
import { ArrowLeft, Search, Users } from 'lucide-react'
import { EmptyState, Skeleton, buttonClass, cardClass } from '../components/ui'
import type { FollowListEntry, FollowListKind, Member } from './api'
import { useAppApi } from './AppApiContext'
import { ErrorNote, MemberAvatarLink, MemberLink, MemberUsername, useLoad } from './components'
import { useFeatures } from './onboarding'
import { NavBack } from './navigation'

/**
 * Followers and Following (UX-44, 20261231700000): /app/u/<username>/followers
 * and /following. Your own lists always; someone else's only while the
 * follow_lists_public switch is on (the server refuses otherwise, and the
 * profile shows the counts without links). Each row: picture, name and
 * @username (each linking to the profile) and Follow / Following. A search box
 * narrows the list on the server; more rows load as you reach the end (or with
 * "Show more").
 */
export function FollowListPage() {
  const { username = '', list = '' } = useParams()
  const api = useAppApi()
  const member = useLoad(() => api.member(username), [api, username])
  const kind: FollowListKind | null = list === 'followers' || list === 'following' ? list : null
  const features = useFeatures()
  const m = member.data
  if (!kind) return <Unavailable />
  if (member.loading && m === undefined) return <ListSkeleton />
  if (member.error !== null) return <ErrorNote error={member.error} />
  if (!m || (!m.isMe && features.followListsPublic !== true)) return <Unavailable own={m?.isMe === true} />
  return <FollowList member={m} kind={kind} />
}

const PAGE = 30

function FollowList({ member, kind }: { member: Member; kind: FollowListKind }) {
  const api = useAppApi()
  const [draft, setDraft] = useState('')
  const [query, setQuery] = useState('')
  const [rows, setRows] = useState<FollowListEntry[] | null>(null)
  const [done, setDone] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const [missing, setMissing] = useState(false)
  const end = useRef<HTMLDivElement | null>(null)
  const loading = useRef(false)

  // The search waits for a short pause in typing.
  useEffect(() => {
    const t = setTimeout(() => setQuery(draft.trim()), 300)
    return () => clearTimeout(t)
  }, [draft])

  async function load(reset: boolean) {
    if (loading.current) return
    loading.current = true
    setBusy(true)
    setError(null)
    try {
      const before = reset ? undefined : rows?.[rows.length - 1]?.followedAt
      const page = await api.followList(member.id, kind, query || undefined, before)
      if (page === null) {
        setMissing(true)
        return
      }
      setRows((r) => {
        const seen = new Set((reset ? [] : (r ?? [])).map((x) => x.id))
        return [...(reset ? [] : (r ?? [])), ...page.filter((x) => !seen.has(x.id))]
      })
      setDone(page.length < PAGE)
    } catch (e) {
      setError(e)
    } finally {
      loading.current = false
      setBusy(false)
    }
  }

  useEffect(() => {
    setRows(null)
    setDone(false)
    void load(true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, member.id, kind, query])

  // Infinite paging: the next page loads as the end of the list comes into view.
  useEffect(() => {
    const el = end.current
    if (!el || done || typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) void load(false)
    })
    io.observe(el)
    return () => io.disconnect()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, done])

  const own = member.isMe
  // Loaded once for the whole list. Until it is known (undefined), and if it can't be
  // known (null), no row offers Follow: your own row must never show one, even briefly.
  const ownId = useOwnId()
  const title = kind === 'followers' ? 'Followers' : 'Following'
  const other: FollowListKind = kind === 'followers' ? 'following' : 'followers'
  if (missing) return <Unavailable own={member.isMe} />
  return (
    <div data-testid="follow-list" data-kind={kind}>
      <NavBack parent={own ? '/app/profile' : `/app/u/${member.username}`}>
        <Link
          to={own ? '/app/profile' : `/app/u/${member.username}`}
          className="mb-1 inline-flex min-h-10 items-center gap-1 text-body font-semibold text-brand-700"
          data-testid="follow-list-back"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" /> {own ? 'Your profile' : member.displayName}
        </Link>
      </NavBack>
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h1 className="font-display text-title font-extrabold tracking-[-0.01em] text-ink-900">
          {title}
          <span className="sr-only">{own ? ' (yours)' : ` of ${member.displayName}`}</span>
        </h1>
        <Link to={`/app/u/${member.username}/${other}`} className="inline-flex min-h-10 items-center text-meta font-semibold text-brand-700 underline underline-offset-2">
          {other === 'followers' ? 'See followers' : 'See following'}
        </Link>
      </div>
      <form role="search" className="mb-3" onSubmit={(e) => {
          e.preventDefault()
          setQuery(draft.trim())
        }}>
        <label htmlFor="follow-list-search" className="sr-only">
          {`Search ${title.toLowerCase()}`}
        </label>
        <div className="relative">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-sp-muted" aria-hidden="true" />
          <input
            id="follow-list-search"
            type="search"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="Name or @username"
            autoComplete="off"
            className="block h-10 w-full rounded-full border border-ink-200 bg-card pl-10 pr-4 text-base text-ink-900 outline-none placeholder:text-sp-muted focus:border-brand-500 focus:ring-2 focus:ring-brand-200"
          />
        </div>
      </form>
      {error !== null && <ErrorNote error={error} />}
      {rows === null && error === null && <ListSkeleton rowsOnly />}
      {rows !== null && rows.length === 0 && (
        <div className={clsx(cardClass, 'px-6 py-9 text-center')} data-testid="follow-list-empty">
          <p className="text-meta leading-relaxed text-ink-600">
            {query
              ? `No one in this list matches "${query}".`
              : kind === 'followers'
                ? own
                  ? 'No one follows you yet.'
                  : `No one follows ${member.displayName} yet.`
                : own
                  ? "You don't follow anyone yet."
                  : `${member.displayName} doesn't follow anyone yet.`}
          </p>
        </div>
      )}
      {rows !== null && rows.length > 0 && (
        <ul className={clsx(cardClass, 'divide-y divide-hairline overflow-hidden')} aria-label={title}>
          {rows.map((r) => (
            <FollowRow key={r.id} entry={r} ownId={ownId} />
          ))}
        </ul>
      )}
      <div ref={end} aria-hidden="true" />
      {rows !== null && rows.length > 0 && !done && (
        <div className="flex justify-center pt-3">
          <button type="button" onClick={() => void load(false)} disabled={busy} className={buttonClass('secondary')}>
            {busy ? 'Loading…' : 'Show more'}
          </button>
        </div>
      )}
    </div>
  )
}

function FollowRow({ entry, ownId }: { entry: FollowListEntry; ownId: string | null | undefined }) {
  const api = useAppApi()
  const [following, setFollowing] = useState(entry.followedByMe)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const canFollow = typeof ownId === 'string' && ownId !== entry.id
  async function toggle() {
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      if (following) await api.unfollow(entry.id)
      else await api.follow(entry.id, 'profile')
      setFollowing(!following)
    } catch (e) {
      setError(e)
    } finally {
      setBusy(false)
    }
  }
  return (
    <li className="flex items-center gap-3 px-4 py-3" data-testid="follow-row">
      <MemberAvatarLink member={entry} size={44} />
      <div className="min-w-0 flex-1">
        <p className="truncate text-body leading-snug">
          <MemberLink member={entry} />
        </p>
        <p className="truncate text-meta text-ink-500">
          <MemberUsername member={entry} />
        </p>
        {error !== null && <ErrorNote error={error} />}
      </div>
      {canFollow && (
        <button
          type="button"
          onClick={toggle}
          disabled={busy}
          aria-pressed={following}
          className={clsx(buttonClass(following ? 'secondary' : 'primary', 'sm'), 'shrink-0')}
          data-testid="follow-row-button"
        >
          {following ? 'Following' : 'Follow'}
          <span className="sr-only">{` ${entry.displayName}`}</span>
        </button>
      )}
    </li>
  )
}

/** The signed-in member's id (to leave the Follow button off your own row): undefined while loading, null if unknown. */
function useOwnId(): string | null | undefined {
  const api = useAppApi()
  const me = useLoad(() => api.me().catch(() => null), [api])
  if (me.loading) return undefined
  return me.data?.id ?? null
}

function ListSkeleton({ rowsOnly = false }: { rowsOnly?: boolean }) {
  return (
    <div role="status" aria-label="Loading the list" className="space-y-3" data-testid="follow-list-loading">
      {!rowsOnly && <Skeleton height={28} width={160} round={false} className="rounded-lg" />}
      {[0, 1, 2].map((i) => (
        <div key={i} className="flex items-center gap-3">
          <Skeleton height={44} width={44} />
          <Skeleton height={16} width={180} round={false} className="rounded" />
        </div>
      ))}
    </div>
  )
}

/** own: your own list on a database without the lists yet (before 20261231700000), so not "only the member can see". */
function Unavailable({ own = false }: { own?: boolean }) {
  return (
    <EmptyState
      icon={<Users className="h-7 w-7" />}
      title="This list isn't available"
      body={own ? 'Followers and Following lists aren’t available yet.' : 'Only the member can see who follows them and who they follow.'}
      action={
        <Link to="/app" className={buttonClass('primary')}>
          Back to your feed
        </Link>
      }
    />
  )
}
