import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ChevronDown, ChevronRight, CircleHelp, Heart, Link2, Pencil, Play, Settings, Share, Users } from 'lucide-react'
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
import { FollowedBy, OwnerMenu, VisitorMenu, useShareProfile } from '../profileSignature'
import { SupportCreatorButton } from '../supportCreator'
import { PhotoThumb, usePhotoLinks } from '../media'
import { VideoThumb } from '../video'
import { formatDuration } from '../videoPrep'
import { usePostReaction } from '../reactions'
import { useReactionSplit } from '../reactionIcon'
import { tileExcerpt, tileLabel } from '../profileGrid'
import { paletteField, ringFor, useV8Field, type V8Field } from '../v8Colour'
import { v8FieldStyle } from '../v8Primitives'
import { useSkinnedField } from '../postExtras'
import { memberSinceLabel, useV8Skin, v8IndexFor } from './profileCreateSkin'
import { TILE_ASPECT, tileShape } from './tileShape'
import './profile-create.css'

/**
 * v8 redesign (design_v3 only), the Profile screens (bucket profile-create). With design_v3 off nothing here renders.
 *
 * Someone else's profile: the cover full width (their own cover, else a colour field from the palette), Back, Share
 * and the menu (Mute reposts, Report, Block) as glass buttons on it; the circle portrait with a coloured ring; the name
 * once in Archivo capitals; "@handle • first creator topic • Member since …"; the bio, why follow and website; Follow,
 * Add to Clique (the same follow and Clique logic, limits, eligibility and replace disclosure) and Support (the same
 * Support sheet: free ways on every build, the Staging-only prototype on Staging). Followers and following stay as one
 * quiet line, so the follow lists are still reachable.
 *
 * Your own profile: the portrait, the name, "@handle • Member since …", colour tiles (Posts, Reactions, In your
 * Clique, from the server's counts and your relationships) and Edit profile; Settings and Help & support as rows at the
 * foot of the page (V8ProfileFoot).
 *
 * v8.2 (founder, Dec 25: "reactions showing up twice, clique showing up twice and posts"): each thing shows once. The
 * counts are the tile row only (on someone else's profile too: Posts and Reactions), and the tabs hold content, never a
 * count: Posts (posts and reactions together, newest first, a reaction marked as one), Stories (posts with a long-form
 * story, only where the read has some) and Saved (yours alone). The Reactions tile filters Posts to reactions; the
 * Clique tile opens your Clique, so the "Your Clique" button shows only when that tile can't (no relationships read).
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
  reactionsOnly = false,
}: {
  member: Member
  onChange: () => Promise<void>
  details: ProfileDetails | null | undefined
  website: string | null | undefined
  postCounts?: MemberPostCounts | null
  onSeePosts: () => void
  onSeeReactions?: () => void
  /** v8.2: the Posts tab shows reactions only (the Reactions tile is pressed). */
  reactionsOnly?: boolean
}) {
  const api = useAppApi()
  const ux = useUx13()
  const features = useFeatures()
  const skin = useV8Skin()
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
  const slot = v8IndexFor(member.id)
  // Dark: the cover's own sampled colour for the ring and the fallback field; light: the palette.
  const coverField = useV8Field({ id: coverUrl ? `cover:${member.id}` : null, src: coverUrl, index: slot, skin })
  const ring = member.isMe ? '#A8D9CF' : skin === 'light' ? '#FFC233' : ringFor(slot, 'dark', coverField).ring
  const bio = details?.bio?.trim() || null
  const followReason = details?.followReason?.trim() || null
  const topic = creator.topics[0] ?? null
  const ownName = member.isMe ? 'Share profile' : `Share ${member.displayName}'s profile`
  const showCover = !member.isMe || !!coverUrl
  const tools = (
    <div className="v8p-tools" data-on={showCover ? 'media' : 'ground'}>
      <button type="button" onClick={() => void share()} aria-label={ownName} title={ownName} className="sig-band-icon" data-testid="profile-band-share">
        <Share className="size-5" strokeWidth={2} aria-hidden="true" />
      </button>
      {member.isMe ? <OwnerMenu /> : <VisitorMenu member={member} onChange={onChange} />}
    </div>
  )
  const handleLine: Array<[string, string | undefined]> = [
    [`@${member.username}`, 'profile-username'],
    ...(!member.isMe && topic ? ([[topic, 'profile-topic']] as Array<[string, string]>) : []),
    ...(since ? ([[since, 'profile-member-since']] as Array<[string, string]>) : []),
  ]

  return (
    <header data-testid="profile-header" data-design="v8" data-design-v3="on" data-context={member.isMe ? 'owner' : 'visitor'} className="v8p" style={{ '--v8p-ring': ring } as CSSProperties}>
      {showCover ? (
        <div className="v8p-cover" data-testid="profile-cover" data-fallback={coverUrl ? undefined : 'true'} style={coverUrl ? undefined : v8FieldStyle(coverField)}>
          {coverUrl && (
            <img
              src={coverUrl}
              alt={`Cover image for ${member.displayName}`}
              style={{ objectPosition: objectPosition(cover!.focalX, cover!.focalY) }}
              onError={() => setCoverFailed(coverUrl)}
              data-testid="custom-cover"
              draggable={false}
            />
          )}
          {ux.navigation && !member.isMe && (
            <div className="v8p-back">
              <BackButton parent="/app/discover" className="sig-band-icon" />
            </div>
          )}
          {tools}
        </div>
      ) : (
        <div className="v8p-top">{tools}</div>
      )}
      <div className="v8p-id" data-cover={showCover ? 'true' : undefined} data-testid="profile-identity-block">
        <div className="v8p-pic" data-testid="profile-picture">
          <span className="v8p-ring">
            {member.isMe && !official ? (
              <span className="block cursor-pointer rounded-full" onClick={() => setPhoto(true)} data-testid="profile-picture-open">
                <PictureAvatar id={member.id} name={member.displayName} size={104} />
              </span>
            ) : (
              <PictureAvatar id={member.id} name={member.displayName} size={104} />
            )}
          </span>
          {member.isMe && !official && <PictureCameraButton onClick={() => setPhoto(true)} hasPicture={hasPicture === true} className="v8p-camera" />}
        </div>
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
        {cliqueSince && (
          <p className="v8p-since" data-testid="profile-clique-since">
            <span aria-hidden="true" />
            {cliqueSince}
          </p>
        )}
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
        <V8Stats member={member} postCounts={postCounts} clique={cliqueCount} onSeePosts={onSeePosts} onSeeReactions={onSeeReactions} reactionsOnly={reactionsOnly} />
        <FollowLine member={member} listsOpen={listsOpen} />
        {!member.isMe && listsOpen && <FollowedBy memberId={member.id} />}
        <div className="v8p-acts" data-testid="profile-actions" data-context={member.isMe ? 'owner' : 'visitor'}>
          {member.isMe ? (
            <div className="v8p-owner" data-testid="profile-owner-actions">
              <Link to="/app/profile?edit=1" className="v8p-btn" data-tone="secondary" data-testid="profile-edit">
                <Pencil className="size-4 shrink-0" aria-hidden="true" /> Edit profile
              </Link>
              {/* The Clique tile opens your Clique; this button only while that tile can't show (no relationships read). */}
              {cliqueCount === null && !rels.loading && (
                <Link to="/app/clique" className="v8p-btn" data-tone="secondary" data-testid="v8-profile-clique-link">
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

/** Followers and following, one quiet line (the follow lists open from it where they are open). */
function FollowLine({ member, listsOpen }: { member: Member; listsOpen: boolean }) {
  const items: Array<[number, string, string]> = [
    [member.followerCount, member.followerCount === 1 ? 'follower' : 'followers', 'followers'],
    [member.followingCount, 'following', 'following'],
  ]
  return (
    <p className="v8p-follow" data-testid="profile-counts" data-layout="line">
      {items.map(([n, word, list], i) => {
        const shown = formatCompact(n)
        const exact = formatNumber(n)
        const body = (
          <>
            <b aria-hidden={shown !== exact ? true : undefined}>{shown}</b>
            {shown !== exact && <span className="sr-only">{exact}</span>}
            {/* A no-break space: the plain one between flex items would collapse. */}
            <span>{`\u00a0${word}`}</span>
          </>
        )
        return (
          <span key={list} className="contents">
            {i > 0 && <i aria-hidden="true" />}
            {listsOpen ? (
              <Link to={`/app/u/${member.username}/${list}`} aria-label={`${exact} ${word}, see the list`} data-testid={`profile-${list}-link`}>
                {body}
              </Link>
            ) : (
              <span data-testid="profile-stat">{body}</span>
            )}
          </span>
        )
      })}
    </p>
  )
}

/**
 * The number tiles (v8.2: on every profile, the only place the counts show). Posts shows the whole Posts tab; Reactions
 * (where the server counts them apart) filters it to reactions and back, so it says whether it is pressed; In your
 * Clique (your own profile only, from your relationships) opens your Clique.
 */
function V8Stats({
  member,
  postCounts,
  clique,
  onSeePosts,
  onSeeReactions,
  reactionsOnly,
}: {
  member: Member
  postCounts?: MemberPostCounts | null
  clique: number | null
  onSeePosts: () => void
  onSeeReactions?: () => void
  reactionsOnly: boolean
}) {
  const skin = useV8Skin()
  const posts = postCounts ? postCounts.originals : member.postCount
  const tiles: Array<{ n: number; label: string; field: V8Field; onClick?: () => void; pressed?: boolean; to?: string; testId: string }> = [
    { n: posts, label: posts === 1 ? 'Post' : 'Posts', field: tileField(0, skin), onClick: onSeePosts, testId: 'v8-stat-posts' },
  ]
  if (postCounts && onSeeReactions)
    tiles.push({
      n: postCounts.reactions,
      label: postCounts.reactions === 1 ? 'Reaction' : 'Reactions',
      field: tileField(1, skin),
      onClick: reactionsOnly ? onSeePosts : onSeeReactions,
      pressed: reactionsOnly,
      testId: 'v8-stat-reactions',
    })
  if (member.isMe && clique !== null) tiles.push({ n: clique, label: 'In your Clique', field: tileField(2, skin), to: '/app/clique', testId: 'v8-stat-clique' })
  return (
    <ul className="v8p-stats" aria-label={member.isMe ? 'Your numbers' : `${member.displayName}'s numbers`} data-testid="v8-own-stats" data-context={member.isMe ? 'owner' : 'visitor'}>
      {tiles.map((t) => {
        const inner = (
          <>
            <b>{formatCompact(t.n)}</b>
            <span>{t.label}</span>
          </>
        )
        const name = `${formatNumber(t.n)} ${t.label}`
        return (
          <li key={t.testId} style={v8FieldStyle(t.field)}>
            {t.to ? (
              <Link to={t.to} aria-label={name} className="v8p-stat v8-press" data-testid={t.testId}>
                {inner}
              </Link>
            ) : (
              <button type="button" onClick={t.onClick} aria-label={name} aria-pressed={t.pressed} className="v8p-stat v8-press" data-testid={t.testId}>
                {inner}
              </button>
            )}
          </li>
        )
      })}
    </ul>
  )
}

/** The tiles' colours: light cobalt, coral, seafoam (the prototype's order); dark the fixed blue, red and green fields. */
function tileField(i: number, skin: 'light' | 'dark'): V8Field {
  return skin === 'light' ? paletteField([0, 1, 3][i], 'light') : paletteField([0, 1, 2][i], 'dark')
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
// The masonry: two columns of tiles, each the picture over a colour footer (a text post is all colour).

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
  /** v8.2: a tile's corner mark beyond the post's own (Posts: "Reaction" for the reactions list; Stories: "Story"). */
  mark?: (p: Post) => TileMark | null
}) {
  const cols: Array<Array<{ p: Post; i: number }>> = [[], []]
  posts.forEach((p, i) => cols[i % 2].push({ p, i }))
  return (
    <div className="v8p-mas-wrap" data-testid={testId} data-layout="v8-masonry">
      <ul className="v8p-mas" aria-label={label}>
        {cols.map((col, c) => (
          <li key={c} className="v8p-mas-col">
            <ul>
              {col.map(({ p, i }) => (
                <li key={p.id}>
                  <V8Tile post={p} index={i} tall={i % 4 === 0 || i % 4 === 3} repost={reposts} sharer={sharer} action={action?.(p)} unavailable={unavailable?.(p) ?? false} mark={mark?.(p) ?? null} />
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
      {footer}
    </div>
  )
}

export type TileMark = 'Reaction' | 'Story'

function V8Tile({ post, index, tall, repost, sharer, action, unavailable, mark = null }: { post: Post; index: number; tall: boolean; repost?: boolean; sharer?: string; action?: ReactNode; unavailable: boolean; mark?: TileMark | null }) {
  const skin = useV8Skin()
  const info = usePostReaction(post.id)
  const take = !!info?.reaction || mark === 'Reaction'
  const corner = mark === 'Story' ? 'Story' : take ? 'Reaction' : repost ? 'Repost' : null
  const kind = post.media?.kind
  // v8.1: the creator's chosen skin, else Auto.
  const field = useSkinnedField(post.id, skin, useV8Field({ id: kind === 'photo' ? post.id : null, src: usePhotoSrc(post), index: index + 1, skin }))
  const label = `${tileLabel(post, { take, repost, sharer, length: kind === 'video' })}${mark === 'Story' ? '. With a story' : ''}`
  const words = tileExcerpt(post.body)
  const first = post.author.displayName.split(/\s+/)[0] || post.author.displayName
  const video = post.media?.kind === 'video' ? post.media : null
  // v8.3: the picture in its own shape (tileShape.ts: 4:5, 1:1 or 16:9); a words post keeps tall and short.
  const shape = kind ? tileShape(post) : null
  return (
    <div className="v8p-tile-wrap">
      <Link
        to={`/app/post/${post.id}`}
        aria-label={label}
        className="v8p-tile v8-press"
        style={v8FieldStyle(field)}
        data-testid="grid-tile"
        data-kind={kind ?? 'text'}
        data-post-id={post.id}
        data-tall={(shape ? shape === 'portrait' : tall) ? 'true' : undefined}
        data-shape={shape ?? undefined}
        data-unavailable={unavailable ? 'true' : undefined}
        data-marked={corner ? 'true' : undefined}
      >
        {kind && (
          <span className="v8p-tile-media" aria-hidden="true" style={shape ? { height: 'auto', aspectRatio: TILE_ASPECT[shape] } : undefined}>
            {kind === 'photo' ? <PhotoThumb post={post} /> : <VideoThumb post={post} badge={false} />}
            {video && (
              <span className="v8-vid v8p-tile-vid">
                <Play className="fill-current" aria-hidden="true" />
                {formatDuration(video.durationMs)}
              </span>
            )}
          </span>
        )}
        <span className="v8p-tile-foot" aria-hidden="true" data-testid={kind ? undefined : 'grid-tile-text-box'}>
          {words && <b data-testid={kind ? undefined : 'grid-tile-text'}>{words}</b>}
          <small>
            {first} <span>·</span> <Heart className="size-3" strokeWidth={2.4} /> {formatCompact(post.likeCount)}
          </small>
        </span>
        {corner && (
          <span className="v8p-tile-mark" aria-hidden="true" data-testid="grid-tile-badges" data-mark={corner.toLowerCase()}>
            {corner}
          </span>
        )}
      </Link>
      {action && <span className="v8p-tile-action">{action}</span>}
    </div>
  )
}

/** A photo post's feed picture (for the dark skin's sampled colour); nothing for videos and text posts. */
function usePhotoSrc(post: Post): string | null {
  const photo = post.media?.kind === 'photo'
  const { links } = usePhotoLinks(photo ? post.id : '')
  return photo ? (links?.feed ?? null) : null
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
// The Reactions tab: one colour row per reaction.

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
    <div data-testid="v8-reaction-rows">
      <ul className="v8p-rrows" aria-label={owner === null ? 'Your reactions' : `${owner}'s reactions`}>
        {all.map((p, i) => (
          <V8ReactionRow key={p.id} post={p} index={i} own={owner === null} />
        ))}
      </ul>
      {error !== null && <ErrorNote error={error} />}
      {!done && (
        <div className="v8p-more">
          <button type="button" onClick={() => void more()} disabled={busy} className="v8p-btn" data-tone="secondary" data-testid="v8-reactions-more">
            {busy ? 'Loading…' : 'Show older reactions'}
          </button>
        </div>
      )}
    </div>
  )
}

const firstName = (n: string) => n.split(/\s+/)[0] || n

function V8ReactionRow({ post, index, own }: { post: Post; index: number; own: boolean }) {
  const skin = useV8Skin()
  const info = usePostReaction(post.id)
  const reaction = info?.reaction ?? null
  const original = reaction?.original ?? null
  const originalCreator = reaction?.originalCreator ?? original?.author ?? null
  const kind = post.media?.kind
  const field = useV8Field({ id: kind === 'photo' ? post.id : null, src: usePhotoSrc(post), index: index + 2, skin })
  // The 50/50 chip and its explanation: today's chip and wording, only while live_points and reaction_identity are on.
  const split = useReactionSplit(post, reaction)
  const toFirst = originalCreator ? firstName(originalCreator.displayName) : null
  const unavailable = !!reaction && reaction.state !== 'available'
  const title = own ? (toFirst ? `You reacted to ${toFirst}` : 'Your reaction') : toFirst ? `${firstName(post.author.displayName)} → ${toFirst}` : firstName(post.author.displayName)
  const said = own
    ? originalCreator
      ? `You reacted to ${originalCreator.displayName}`
      : 'Your reaction'
    : originalCreator
      ? `${post.author.displayName} reacted to ${originalCreator.displayName}`
      : `Reaction by ${post.author.displayName}`
  const words = tileExcerpt(post.body).replace(/\s+/g, ' ')
  const likes = `${formatNumber(post.likeCount)} ${post.likeCount === 1 ? 'like' : 'likes'}`
  return (
    <li className="v8p-rrow" style={v8FieldStyle(field)} data-testid="v8-reaction-row" data-post-id={post.id}>
      <span className="v8p-rc" aria-hidden="true">
        <span className="v8p-rc-face">
          <PictureAvatar id={post.author.id} name={post.author.displayName} size={48} />
        </span>
        <span className="v8p-rc-face">
          {kind === 'photo' ? (
            <PhotoThumb post={post} />
          ) : kind === 'video' ? (
            <VideoThumb post={post} />
          ) : originalCreator ? (
            <PictureAvatar id={originalCreator.id} name={originalCreator.displayName} size={48} />
          ) : null}
        </span>
      </span>
      <div className="v8p-rr-t">
        <Link to={`/app/post/${post.id}`} className="v8p-rr-link" aria-label={`${said}${words ? `: ${words}` : ''}, ${likes}`}>
          <b aria-hidden="true">{title}</b>
        </Link>
        {words && <span aria-hidden="true">{words}</span>}
        {unavailable && <span className="v8p-rr-note">The original post isn't available.</span>}
        {split && <span className="v8p-rr-split">{split.chip}</span>}
      </div>
      <span className="v8p-rr-c" aria-hidden="true">
        {formatCompact(post.likeCount)}
        <small>{post.likeCount === 1 ? 'like' : 'likes'}</small>
      </span>
      {split?.panel && <div className="v8p-rr-panel">{split.panel}</div>}
    </li>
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

/** The reactions filter's line over the Posts tab (v8.2): what shows, and the way back to everything. */
export function V8ReactionsFilter({ onShowAll }: { onShowAll: () => void }) {
  return (
    <p className="v8p-filter" data-testid="v8-reactions-filter">
      <span>Showing reactions only</span>
      <button type="button" onClick={onShowAll} className="v8p-filter-all" data-testid="v8-reactions-filter-all">
        Show all posts
      </button>
    </p>
  )
}
