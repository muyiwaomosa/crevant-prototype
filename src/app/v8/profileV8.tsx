import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ChevronDown, ChevronRight, CircleHelp, Link2, Settings, Share, SlidersHorizontal, Users } from 'lucide-react'
import { formatCompact, formatNumber } from '../../lib/format'
import { cursorOf, websiteLabel, type Member, type MemberPostCounts, type Post, type PostCursor, type ProfileDetails } from '../api'
import { useAppApi } from '../AppApiContext'
import { ErrorNote, RelationshipButtons, useLoad } from '../components'
import { OfficialProfileActions } from '../official'
import { OfficialBadge, useIsOfficial } from '../officialContext'
import { SampleCreatorBadge, SampleCreatorDisclosure } from '../sampleCreators'
import { MoreAboutMe, usePublicCreatorInfo } from '../profileIdentity'
import { AvatarEditor, PictureAvatar, PictureCameraButton, useHasPicture } from '../avatars'
import { cliqueSinceLabel, useCliqueAddedAt } from '../cliqueSince'
import { objectPosition, useCoverLink } from '../covers'
import { useFeatures } from '../onboarding'
import { BackButton, useUx13 } from '../navigation'
import { useFeedbackAccess } from '../feedback'
import { FollowedBy, VisitorMenu, useShareProfile } from '../profileSignature'
import { SupportCreatorButton } from '../supportCreator'
import { usePostReaction } from '../reactions'
import { tileLabel } from '../profileGrid'
import { ClassicGrid, ClassicTile } from './classicGrid'
import { personStyle } from './person'
import { memberSinceLabel } from './profileCreateSkin'
import './profile-create.css'

/**
 * The Profile screens (design_v3), the calmer look (founder approved, Dec 28, 2026): the top half is one card in the
 * person's own soft colour (person.ts), the bottom half the classic grid everyone knows.
 *
 * The card: their cover, if they have one, their picture in its ring, the name once, "@handle · first creator topic ·
 * Member since …", the bio, why follow and website, one row of numbers, then the actions. Someone else's: Follow, Add to
 * Clique (the same follow and Clique logic, limits, eligibility and replace disclosure) and Support (the same Support
 * sheet). Your own: Edit profile and Insights; Settings is the icon at the top, and Settings and Help & support are rows
 * at the foot (V8ProfileFoot).
 */

/** "Member since March 2026" from the server's Member since read; null (no line) without it, on null or on an error. */
export function useMemberSince(memberId: string): string | null {
  // api.memberSince (app_member_since): optional on the interface; a missing function reads as null there.
  const api = useAppApi()
  const [since, setSince] = useState<string | null>(null)
  useEffect(() => {
    let live = true
    setSince(null)
    if (typeof api.memberSince !== 'function') return
    api.memberSince(memberId).then(
      (v) => {
        if (live) setSince(memberSinceLabel(v))
      },
      () => {
        if (live) setSince(null)
      },
    )
    return () => {
      live = false
    }
  }, [api, memberId])
  return since
}

export function V8ProfileHeader({
  member,
  onChange,
  details,
  website,
  postCounts,
  onSeePosts,
  onSeeReactions,
}: {
  member: Member
  onChange: () => Promise<void>
  details: ProfileDetails | null | undefined
  website: string | null | undefined
  postCounts?: MemberPostCounts | null
  onSeePosts: () => void
  onSeeReactions?: () => void
}) {
  const api = useAppApi()
  const ux = useUx13()
  const features = useFeatures()
  const listsOpen = features.followLists === true && (member.isMe || features.followListsPublic === true)
  const clique = !member.isMe && member.inMyClique
  const cliqueAddedAt = useCliqueAddedAt(member.id, clique)
  const cliqueSince = clique && cliqueAddedAt ? cliqueSinceLabel(cliqueAddedAt) : null
  const official = useIsOfficial(member.id)
  const creator = usePublicCreatorInfo(member.id)
  const hasPicture = useHasPicture(member.id)
  const since = useMemberSince(member.id)
  // Your own Clique's size, for its tile (null where the relationships read fails: the "Your Clique" button then).
  const rels = useLoad(async () => (member.isMe ? ((await api.relationships().catch(() => null)) ?? null) : null), [api, member.isMe], {
    cacheKey: member.isMe ? `v8-own-clique:${member.id}` : undefined,
  })
  const cliqueCount = member.isMe && rels.data ? rels.data.filter((r) => r.inMyClique).length : null
  const [photo, setPhoto] = useState(false)
  const share = useShareProfile(member)
  const cover = useCoverLink(member.id)
  const [coverFailed, setCoverFailed] = useState<string | null>(null)
  const coverUrl = cover && coverFailed !== cover.url ? cover.url : null
  const bio = details?.bio?.trim() || null
  const followReason = details?.followReason?.trim() || null
  const topic = creator.topics[0] ?? null
  const ownName = member.isMe ? 'Share profile' : `Share ${member.displayName}'s profile`
  const handleLine: Array<[string, string | undefined]> = [
    [`@${member.username}`, 'profile-username'],
    ...(!member.isMe && topic ? ([[topic, 'profile-topic']] as Array<[string, string]>) : []),
  ]

  return (
    <header data-testid="profile-header" data-design="v8" data-design-v3="on" data-context={member.isMe ? 'owner' : 'visitor'} className="v8p" style={personStyle(member.id)}>
      <div className="v8p-top">
        {!member.isMe && ux.navigation && <BackButton parent="/app/discover" className="sig-band-icon" />}
        <span className="v8p-top-t" aria-hidden="true">
          {member.isMe ? 'Profile' : `@${member.username}`}
        </span>
        <div className="v8p-tools">
          <button type="button" onClick={() => void share()} aria-label={ownName} title={ownName} className="sig-band-icon" data-testid="profile-band-share">
            <Share className="size-5" strokeWidth={2} aria-hidden="true" />
          </button>
          {member.isMe ? (
            <Link to="/app/settings" aria-label="Settings" title="Settings" className="sig-band-icon" data-testid="header-settings" data-tour="settings">
              <SlidersHorizontal className="size-5" strokeWidth={2} aria-hidden="true" />
            </Link>
          ) : (
            <VisitorMenu member={member} onChange={onChange} />
          )}
        </div>
      </div>
      <div className="v8p-id" data-testid="profile-identity-block">
        {coverUrl && (
          <div className="v8p-cover" data-testid="profile-cover">
            <img
              src={coverUrl}
              alt={`Cover image for ${member.displayName}`}
              style={{ objectPosition: objectPosition(cover!.focalX, cover!.focalY) }}
              onError={() => setCoverFailed(coverUrl)}
              data-testid="custom-cover"
              draggable={false}
            />
          </div>
        )}
        <div className="v8p-who">
        <div className="v8p-pic" data-testid="profile-picture">
          <span className="v8p-ring">
            {member.isMe && !official ? (
              <span className="block cursor-pointer rounded-full" onClick={() => setPhoto(true)} data-testid="profile-picture-open">
                <PictureAvatar id={member.id} name={member.displayName} size={76} />
              </span>
            ) : (
              <PictureAvatar id={member.id} name={member.displayName} size={76} />
            )}
          </span>
          {member.isMe && !official && <PictureCameraButton onClick={() => setPhoto(true)} hasPicture={hasPicture === true} className="v8p-camera" />}
        </div>
        <div className="v8p-names">
        <div className="v8p-name-row" data-testid="profile-identity">
          <h1 className="v8p-name">{member.displayName}</h1>
          <OfficialBadge memberId={member.id} size="sm" />
          <SampleCreatorBadge memberId={member.id} size="sm" />
        </div>
        <p className="v8p-hdl" data-testid="v8-profile-handle">
          {handleLine.map(([part, testId], i) => (
            <span key={testId} className="contents">
              {i > 0 && <i aria-hidden="true" />}
              <span data-testid={testId}>{part}</span>
            </span>
          ))}
        </p>
        {since && (
          <p className="v8p-hdl v8p-joined" data-testid="profile-member-since">
            {since}
          </p>
        )}
        {cliqueSince && (
          <p className="v8p-since" data-testid="profile-clique-since">
            <span aria-hidden="true" />
            {cliqueSince}
          </p>
        )}
        </div>
        </div>
        {(bio || followReason || website) && (
          <div className="v8p-about" data-testid="member-about">
            {bio && <p className="v8p-bio">{bio}</p>}
            {followReason && (
              <p className="v8p-reason" data-testid="member-follow-reason">
                <span className="sr-only">Why follow: </span>
                {followReason}
              </p>
            )}
            {website && (
              <a href={website} target="_blank" rel="nofollow ugc noopener noreferrer" className="v8p-web" data-testid="member-website">
                <Link2 className="size-4 shrink-0" aria-hidden="true" />
                <span className="truncate">{websiteLabel(website)}</span>
              </a>
            )}
          </div>
        )}
        <SampleCreatorDisclosure memberId={member.id} />
        <V8Stats member={member} postCounts={postCounts} clique={cliqueCount} listsOpen={listsOpen} onSeePosts={onSeePosts} onSeeReactions={onSeeReactions} />
        {!member.isMe && listsOpen && <FollowedBy memberId={member.id} />}
        <div className="v8p-acts" data-testid="profile-actions" data-context={member.isMe ? 'owner' : 'visitor'}>
          {member.isMe ? (
            <div className="v8p-owner" data-testid="profile-owner-actions">
              <Link to="/app/profile?edit=1" className="v8p-btn" data-tone="card" data-testid="profile-edit">
                Edit profile
              </Link>
              <Link to="/app/insights" className="v8p-btn" data-tone="card" data-testid="header-insights">
                Insights
              </Link>
              {/* The Clique tile opens your Clique; this button only while that tile can't show (no relationships read). */}
              {cliqueCount === null && !rels.loading && (
                <Link to="/app/clique" className="v8p-btn" data-tone="card" data-testid="v8-profile-clique-link">
                  <Users className="size-4 shrink-0" aria-hidden="true" /> Your Clique
                </Link>
              )}
            </div>
          ) : official ? (
            <OfficialProfileActions memberId={member.id} followedByMe={member.followedByMe} onChange={onChange} />
          ) : (
            <RelationshipButtons
              member={member}
              onChange={onChange}
              size="md"
              source="profile"
              postsHref={member.postCount > 0 ? '#posts' : undefined}
              variant="signature"
              extra={<SupportCreatorButton creator={member} onChange={onChange} onShare={share} onSeePosts={onSeePosts} onSeeReactions={onSeeReactions} className="v8p-support" />}
            />
          )}
        </div>
        <MoreAboutMe info={creator} />
      </div>
      {photo && <AvatarEditor open hasPicture={hasPicture === true} onClose={() => setPhoto(false)} />}
    </header>
  )
}

/**
 * The numbers, in one row: Posts and (where the server counts them apart) Reactions open their tabs; Followers and
 * Following open their lists where those are open; Clique, on your own profile alone, opens your Clique (nobody else is
 * ever told how many are in it).
 */
function V8Stats({ member, postCounts, clique, listsOpen, onSeePosts, onSeeReactions }: { member: Member; postCounts?: MemberPostCounts | null; clique: number | null; listsOpen: boolean; onSeePosts: () => void; onSeeReactions?: () => void }) {
  const posts = postCounts ? postCounts.originals : member.postCount
  type Stat = { n: number; label: string; name?: string; onClick?: () => void; to?: string; testId: string }
  const stats: Stat[] = [{ n: posts, label: posts === 1 ? 'Post' : 'Posts', onClick: onSeePosts, testId: 'v8-stat-posts' }]
  if (postCounts && onSeeReactions && !member.isMe) stats.push({ n: postCounts.reactions, label: postCounts.reactions === 1 ? 'Reaction' : 'Reactions', onClick: onSeeReactions, testId: 'v8-stat-reactions' })
  stats.push(
    { n: member.followerCount, label: member.followerCount === 1 ? 'Follower' : 'Followers', to: listsOpen ? `/app/u/${member.username}/followers` : undefined, testId: 'profile-followers' },
    { n: member.followingCount, label: 'Following', to: listsOpen ? `/app/u/${member.username}/following` : undefined, testId: 'profile-following' },
  )
  if (member.isMe && clique !== null) stats.push({ n: clique, label: 'Clique', name: 'in your Clique', to: '/app/clique', testId: 'v8-stat-clique' })
  return (
    <ul className="v8p-stats" aria-label={member.isMe ? 'Your numbers' : `${member.displayName}'s numbers`} data-testid="profile-counts" data-context={member.isMe ? 'owner' : 'visitor'}>
      {stats.map((t) => {
        const inner = (
          <>
            <b>{formatCompact(t.n)}</b>
            <span>{t.label}</span>
          </>
        )
        const name = `${formatNumber(t.n)} ${t.name ?? t.label}`
        return (
          <li key={t.testId}>
            {t.to ? (
              <Link to={t.to} aria-label={/^profile-/.test(t.testId) ? `${name}, see the list` : name} className="v8p-stat" data-testid={/^profile-/.test(t.testId) ? `${t.testId}-link` : t.testId}>
                {inner}
              </Link>
            ) : t.onClick ? (
              <button type="button" onClick={t.onClick} aria-label={name} className="v8p-stat" data-testid={t.testId}>
                {inner}
              </button>
            ) : (
              <span className="v8p-stat" data-testid="profile-stat">
                <span className="sr-only">{name}</span>
                <span className="contents" aria-hidden="true">
                  {inner}
                </span>
              </span>
            )}
          </li>
        )
      })}
    </ul>
  )
}

// ---------------------------------------------------------------------------
// Your own profile's foot: Settings and Help & support.

export function V8ProfileFoot() {
  const [open, setOpen] = useState(false)
  const { available } = useFeedbackAccess()
  const listId = 'v8-help-list'
  return (
    <div className="v8p-foot" data-testid="v3-help">
      <Link to="/app/settings" className="v8p-row" data-testid="v8-profile-settings">
        <span className="v8p-row-ic" aria-hidden="true">
          <Settings className="size-5" />
        </span>
        <span className="v8p-row-tx">
          <b>Settings</b>
          <span>Appearance, privacy and your account</span>
        </span>
        <ChevronRight className="size-5 shrink-0" aria-hidden="true" />
      </Link>
      <button
        type="button"
        className="v8p-row"
        aria-label="Help & support"
        aria-describedby={`${listId}-sub`}
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => setOpen((o) => !o)}
        data-testid="v3-help-toggle"
      >
        <span className="v8p-row-ic" aria-hidden="true">
          <CircleHelp className="size-5" />
        </span>
        <span className="v8p-row-tx">
          <b>Help &amp; support</b>
          <span id={`${listId}-sub`}>{available ? 'Guides, contact and reporting' : 'Guides and getting started'}</span>
        </span>
        <ChevronDown className="v8p-chev size-5 shrink-0" aria-hidden="true" />
      </button>
      <ul id={listId} hidden={!open} className="v8p-help-list" data-testid="v3-help-list">
        <li>
          <Link to="/app/help" className="v8p-help-item" data-testid="v3-help-centre">
            Help centre
            <ChevronRight className="size-5" aria-hidden="true" />
          </Link>
        </li>
        {available && (
          <li>
            <Link to="/app/feedback" state={{ feedbackFrom: 'other' }} className="v8p-help-item" data-testid="v3-help-contact">
              Contact support
              <ChevronRight className="size-5" aria-hidden="true" />
            </Link>
          </li>
        )}
        {available && (
          <li>
            <Link to="/app/feedback" state={{ feedbackFrom: 'other' }} className="v8p-help-item" data-testid="v3-help-report">
              Report a problem
              <ChevronRight className="size-5" aria-hidden="true" />
            </Link>
          </li>
        )}
      </ul>
    </div>
  )
}

// ---------------------------------------------------------------------------
// The posts: the classic grid (classicGrid.tsx), three across.

export function V8Masonry({
  posts,
  label,
  testId = 'profile-grid',
  reposts,
  sharer,
  action,
  unavailable,
  footer,
  mark,
}: {
  posts: Post[]
  label: string
  testId?: string
  reposts?: boolean
  sharer?: string
  /** A control on each tile (Saved: Remove from Saved). */
  action?: (p: Post) => ReactNode
  /** A post that can't be shown (no picture, no words): a quiet tile. */
  unavailable?: (p: Post) => boolean
  footer?: ReactNode
  /** What a tile is beyond its own picture ("Reaction" is in its name and its shape; "Story" is written on it). */
  mark?: (p: Post) => TileMark | null
}) {
  return (
    <div className="v8p-grid" data-testid={testId}>
      <ClassicGrid label={label}>
        {posts.map((p) => (
          <ProfileTile key={p.id} post={p} repost={reposts} sharer={sharer} action={action?.(p)} unavailable={unavailable?.(p) ?? false} mark={mark?.(p) ?? null} />
        ))}
      </ClassicGrid>
      {footer}
    </div>
  )
}

export type TileMark = 'Reaction' | 'Story'

function ProfileTile({ post, repost, sharer, action, unavailable, mark }: { post: Post; repost?: boolean; sharer?: string; action?: ReactNode; unavailable: boolean; mark: TileMark | null }) {
  const reaction = usePostReaction(post.id)?.reaction ?? null
  const take = !!reaction || mark === 'Reaction'
  const to = !reaction ? '' : reaction.state !== 'available' ? 'The original post isn’t available' : reaction.original ? `To ${reaction.original.author.displayName}’s post` : ''
  const parts = [tileLabel(post, { take, repost, sharer, length: post.media?.kind === 'video' }), to, mark === 'Story' ? 'With a story' : '']
  const label = parts.filter(Boolean).reduce((a, b) => `${a}${/[.!?…]$/.test(a) ? '' : '.'} ${b}`)
  return <ClassicTile post={post} label={label} mark={mark === 'Story' ? 'Story' : repost ? 'Repost' : null} unavailable={unavailable} action={action} state={take ? { play: true } : undefined} />
}

/** The profile grid's v8 look, with "Show older" paging (the same list, order and pages as the classic grid). */
export function V8ProfileGridBody({
  all,
  reposts,
  sharer,
  done,
  busy,
  error,
  more,
  label,
  mark,
  testId,
}: {
  all: Post[]
  reposts?: boolean
  sharer?: string
  done: boolean
  busy: boolean
  error: unknown
  more: () => void
  label?: string
  mark?: (p: Post) => TileMark | null
  testId?: string
}) {
  const end = useRef<HTMLDivElement>(null)
  const moreRef = useRef(more)
  moreRef.current = more
  useEffect(() => {
    if (done || error !== null || !end.current || typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver((es) => {
      if (es.some((e) => e.isIntersecting)) moreRef.current()
    }, { rootMargin: '400px' })
    io.observe(end.current)
    return () => io.disconnect()
  }, [done, error, all.length])
  return (
    <V8Masonry
      posts={all}
      label={label ?? (reposts ? 'Reposts' : 'Posts')}
      reposts={reposts}
      sharer={sharer}
      mark={mark}
      testId={testId}
      footer={
        <>
          {error !== null && <ErrorNote error={error} />}
          <div ref={end} aria-hidden="true" />
          {!done && all.length > 0 && (
            <div className="v8p-more">
              <button type="button" onClick={more} disabled={busy} className="v8p-btn" data-tone="secondary" data-testid="profile-grid-more">
                {busy ? 'Loading…' : reposts ? 'Show older reposts' : 'Show older posts'}
              </button>
            </div>
          )}
        </>
      }
    />
  )
}

// ---------------------------------------------------------------------------
// The Reactions tab: every reaction, in its corner frame.

export function V8ReactionRows({ first, owner, loadOlder }: { first: Post[]; /** Whose reactions (null: your own). */ owner: string | null; loadOlder: (before: PostCursor) => Promise<Post[]> }) {
  const [older, setOlder] = useState<Post[]>([])
  const [done, setDone] = useState(first.length < 20)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const seen = new Set<string>()
  const all = [...first, ...older].filter((p) => (seen.has(p.id) ? false : (seen.add(p.id), true)))
  async function more() {
    const last = all[all.length - 1]
    if (!last || busy) return
    setBusy(true)
    setError(null)
    try {
      const next = await loadOlder(cursorOf(last))
      setOlder((o) => [...o, ...next])
      if (next.length < 20) setDone(true)
    } catch (e) {
      setError(e)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div data-testid="v8-reactions-grid">
      <V8ProfileGridBody all={all} done={done} busy={busy} error={error} more={() => void more()} label={owner === null ? 'Your reactions' : `${owner}'s reactions`} mark={() => 'Reaction'} />
    </div>
  )
}

// ---------------------------------------------------------------------------
// v8.2: the Posts tab, posts and reactions together, and the Stories tab.

const PAGE = 20
const timeOf = (p: Post) => Date.parse(p.createdAt)
function unique(list: Post[]): Post[] {
  const seen = new Set<string>()
  return list.filter((p) => (seen.has(p.id) ? false : (seen.add(p.id), true)))
}

/**
 * Two lists the server pages apart (originals and reactions, each newest first on (time, id)) shown as one, newest
 * first. A post shows only once nothing older than it can still arrive from the other list: below the oldest post
 * loaded of a list that has more, the merge waits, and "Show older" (or reaching the end) loads that list next.
 */
export function mergePages(
  a: { posts: Post[]; done: boolean },
  b: { posts: Post[]; done: boolean },
): { shown: Post[]; next: Array<'a' | 'b'> } {
  const ends = ([['a', a], ['b', b]] as const).filter(([, l]) => !l.done && l.posts.length > 0).map(([k, l]) => [k, timeOf(l.posts[l.posts.length - 1])] as const)
  const cutoff = ends.length ? Math.max(...ends.map(([, t]) => t)) : -Infinity
  const shown = unique([...a.posts, ...b.posts])
    .filter((p) => timeOf(p) >= cutoff)
    .sort((x, y) => timeOf(y) - timeOf(x) || (y.id < x.id ? -1 : y.id > x.id ? 1 : 0))
  return { shown, next: ends.filter(([, t]) => t === cutoff).map(([k]) => k) }
}

/**
 * Posts (v8.2, with profile_reactions): the member's posts and reactions in one masonry, newest first, each reaction
 * marked "Reaction". Each list pages from the server as before; `onLoaded` hears every post loaded (for Stories).
 */
export function V8PostsAndReactions({
  originals,
  reactions,
  loadOriginals,
  loadReactions,
  onLoaded,
}: {
  originals: Post[]
  reactions: Post[]
  loadOriginals: (before: PostCursor) => Promise<Post[]>
  loadReactions: (before: PostCursor) => Promise<Post[]>
  onLoaded?: (posts: Post[]) => void
}) {
  const [olderA, setOlderA] = useState<Post[]>([])
  const [olderB, setOlderB] = useState<Post[]>([])
  const [doneA, setDoneA] = useState(originals.length < PAGE)
  const [doneB, setDoneB] = useState(reactions.length < PAGE)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const a = unique([...originals, ...olderA])
  const b = unique([...reactions, ...olderB])
  const reactionIds = new Set(b.map((p) => p.id))
  const { shown, next } = mergePages({ posts: a, done: doneA }, { posts: b, done: doneB })
  const loadedKey = [...a, ...b].map((p) => p.id).join(',')
  const heard = useRef(onLoaded)
  heard.current = onLoaded
  useEffect(() => {
    heard.current?.(mergePages({ posts: a, done: true }, { posts: b, done: true }).shown)
    // Only when the loaded ids change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadedKey])
  async function more() {
    if (busy || next.length === 0) return
    setBusy(true)
    setError(null)
    try {
      await Promise.all(
        next.map(async (k) => {
          const list = k === 'a' ? a : b
          const got = await (k === 'a' ? loadOriginals : loadReactions)(cursorOf(list[list.length - 1]))
          ;(k === 'a' ? setOlderA : setOlderB)((o) => [...o, ...got])
          if (got.length < PAGE) (k === 'a' ? setDoneA : setDoneB)(true)
        }),
      )
    } catch (e) {
      setError(e)
    } finally {
      setBusy(false)
    }
  }
  return (
    <V8ProfileGridBody
      all={shown}
      done={doneA && doneB}
      busy={busy}
      error={error}
      more={() => void more()}
      label="Posts and reactions"
      mark={(p) => (reactionIds.has(p.id) ? 'Reaction' : null)}
    />
  )
}

/** Stories (v8.2): the posts loaded on this profile that carry a long-form story, newest first, each marked "Story". */
export function V8Stories({ posts, owner }: { posts: Post[]; owner: string | null }) {
  return <V8Masonry posts={posts} label={owner === null ? 'Your stories' : `${owner}'s stories`} testId="v8-stories-grid" mark={() => 'Story'} />
}
