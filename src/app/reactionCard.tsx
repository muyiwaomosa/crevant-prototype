import clsx from 'clsx'
import { useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { LinkedText } from '../lib/linkify'
import { ArrowLeftRight, Play } from 'lucide-react'
import type { MemberSummary, Post, PostReaction, ReactionOriginal } from './api'
import { MemberAvatarLink, MemberLink, MemberUsername, When, profilePath } from './components'
import { useFeaturesState } from './onboarding'
import { useDesignV3On } from './designV2'
import { PhotoThumb, PostPhoto } from './media'
import { PostVideo, VideoThumb } from './video'
import { TakeCommentLine } from './conversations'
import { SequencedTake, useTakePieces } from './takeSequenceView'
import { FLOATING_LABEL, FLOATING_WINDOW, REACTION_MEDIA_FRAME, RecordedReaction, WrittenReaction, immersiveAspect, reactionMediaStyle } from './reactionPlayer'
import { isRecordedReaction, isWrittenAtMoment } from './reactionTimeline'
import { SplitpostReactionIcon, useReactionSplit } from './reactionIcon'
import { KeptCaption, KeptMedia, PermanenceNote, PermanenceOriginalBlock, originalCreatorFor, usePermanenceDisplay } from './reactionPermanence'

/**
 * SP-PRODUCT-005B (approved reaction design, founder screenshot Dec 18; reaction_identity): how a reaction post is
 * presented in Home, Discover, Profile and on its own page, so it is recognised at a glance while scrolling.
 *
 * - Written reactions (and photo-over-text or text-over-photo): the Signature Split Card. One card with rounded outer
 *   corners: the reaction creator's section first on a soft cobalt tint (avatar, name, @username · time, a cobalt
 *   REACTION badge, the menu, their words), then the original creator's section on a soft mint tint (avatar, name,
 *   @username · time, a mint ORIGINAL badge, the original), joined by a fine diagonal divider rising left to right with
 *   the circular reaction emblem on it towards the right. One shared interaction row beneath the whole card (the
 *   post's own, components.tsx).
 * - Video reactions (recorded, written at a moment, sequenced) and photo-on-photo: immersive. Overlapping avatars
 *   (the reaction creator over the original creator), "Jordan Lee [reacted to] Mia Chen", the commentary above the
 *   media, the original as the main picture and the reaction in a floating window (reactionPlayer.tsx, unchanged in
 *   behaviour: sync, audio, seeking, sequencing, persistence and camera work as before).
 *
 * Both creators stay independently identifiable: each avatar and name links to its own profile. Text sizes come from
 * the Cobalt Signature scale; colours from the tokens (index.css, designV2Dark.css), so light and dark both work.
 */

export type ReactionLayout = 'split' | 'recorded' | 'written' | 'sequenced' | 'photo-pair' | 'written-visual'

/** SP-PRODUCT-007 refinements (Floating, founder approved): an original with a picture or a video. */
const visualOriginal = (reaction: PostReaction) => reaction.original?.media?.kind === 'photo' || reaction.original?.media?.kind === 'video'

/** Which presentation a reaction gets (pieces: the take's pieces, null for an ordinary take or before they are read). */
export function reactionLayout(post: Post, reaction: PostReaction, pieces: ReturnType<typeof useTakePieces>, takeV2: boolean): ReactionLayout {
  if (takeV2 && pieces !== null && isRecordedReaction(pieces)) return 'recorded'
  if (takeV2 && pieces !== null && isWrittenAtMoment(pieces) && (reaction.original == null || reaction.original.media?.kind === 'video')) return 'written'
  if (pieces && pieces.length > 0) return 'sequenced'
  // SP-PRODUCT-007 refinements (Floating): a photo reaction floats over the original's photo or video, and words
  // written to a visual original sit under it, with the same identity. A reaction to a text original (no longer
  // published) or one whose original is no longer live keeps the Split Card.
  if (post.media?.kind === 'photo' && reaction.original?.media?.kind === 'photo') return 'photo-pair'
  if (post.media?.kind === 'photo' && visualOriginal(reaction) && reaction.state === 'available') return 'photo-pair'
  if (!post.media && visualOriginal(reaction) && reaction.state === 'available') return 'written-visual'
  return 'split'
}

/** Name, linked to the profile, bold, cut short with an ellipsis when it is long. */
function Name({ member, className, editorial = false }: { member: MemberSummary; className?: string; editorial?: boolean }) {
  return (
    <span
      className={clsx('block min-w-0 truncate text-text-primary [&_a]:text-text-primary', editorial ? 'font-display font-normal [&_a]:font-display [&_a]:font-normal' : 'font-bold [&_a]:font-bold', className)}
      data-testid="reaction-name"
    >
      <MemberLink member={member} short />
    </span>
  )
}

/** "@username · 2h ago": the username links to the profile, the time to the post. */
function Meta({ member, when, extra }: { member: MemberSummary; when: ReactNode; extra?: ReactNode }) {
  return (
    <p className="flex min-w-0 items-center gap-1.5 text-meta leading-normal text-text-secondary">
      <span className="min-w-0 truncate">
        {profilePath(member) && (
          <>
            <MemberUsername member={member} />
            {when ? <> ·{' '}</> : null}
          </>
        )}
        {when}
      </span>
      {extra}
    </p>
  )
}

/**
 * The Signature Split Card's section byline: avatar, name and badge, the meta line, and the menu (reaction only).
 * SP-PRODUCT-005 UI corrections (founder review, Dec 19): with an `aside` (the 50/50 Split indicator, only while
 * live_points is on) the badges get a line of their own above the name: the REACTION identifier on the left, 50/50 on
 * the right, justified apart with a constant gap. Neither badge ever shrinks, and the name keeps the full width of
 * the line below, so at 320px nothing overlaps and the name is not squeezed out. Without an aside the byline is
 * unchanged: name and badge on one line.
 */
function SectionByline({ member, badge, when, menu, extra, aside, ring, anonLabel = 'Original post' }: { member: MemberSummary | null; badge: ReactNode; when: ReactNode; menu?: ReactNode; extra?: ReactNode; aside?: ReactNode; ring?: boolean; anonLabel?: string }) {
  const name = member ? <Name member={member} /> : <span className="min-w-0 truncate font-bold text-text-secondary">{anonLabel}</span>
  return (
    <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3">
      {member ? <MemberAvatarLink member={member} size={44} ring={ring ? 'clique' : 'none'} /> : <span className="size-11 rounded-full bg-surface-card/70" aria-hidden="true" />}
      <div className="min-w-0">
        {aside ? (
          <>
            <div className="flex min-w-0 items-center justify-between gap-2" data-testid="reaction-byline-row">
              <span className="flex min-w-0 items-center" data-testid="reaction-byline-identity">
                {badge}
              </span>
              <span className="-my-2 flex shrink-0 items-center" data-testid="reaction-byline-aside">
                {aside}
              </span>
            </div>
            <p className="mt-1 flex min-w-0 text-subhead leading-tight" data-testid="reaction-byline-name">
              {name}
            </p>
          </>
        ) : (
          <p className="flex min-w-0 items-center gap-2 text-subhead leading-tight">
            {name}
            {badge}
          </p>
        )}
        {member ? <Meta member={member} when={when} extra={extra} /> : <p className="text-meta text-text-secondary">{when}</p>}
      </div>
      {menu ?? <span aria-hidden="true" />}
    </div>
  )
}

const BADGE = 'shrink-0 rounded-full px-2.5 py-0.5 text-caption font-bold uppercase leading-normal tracking-wide'

export function ReactionBadge() {
  return (
    <span className={clsx(BADGE, 'bg-accent-fill text-on-accent')} data-testid="reaction-badge">
      Reaction
    </span>
  )
}
export function OriginalBadge() {
  return (
    <span className={clsx(BADGE, 'bg-original-badge text-on-original-badge')} data-testid="original-badge">
      Original
    </span>
  )
}

/**
 * The divider between the two sections: a fine diagonal line rising left to right (the Splitpost stripe), drawn over
 * the foot of the reaction's section so the mint begins along it; the emblem sits on it towards the right.
 */
function SplitDivider() {
  return (
    <div className="relative h-0" data-testid="reaction-split-divider">
      <svg viewBox="0 0 100 24" preserveAspectRatio="none" className="absolute inset-x-0 bottom-0 h-6 w-full" aria-hidden="true" focusable="false">
        <polygon points="0,24 100,0 100,24" className="fill-original-tint" />
        <line x1="0" y1="24" x2="100" y2="0" className="stroke-reaction-divider" strokeWidth="3" vectorEffect="non-scaling-stroke" />
      </svg>
      <span
        className="absolute bottom-[19px] right-5 z-10 grid size-12 translate-y-1/2 place-items-center rounded-full bg-reaction-emblem shadow-md ring-1 ring-border/60"
        aria-hidden="true"
        data-testid="reaction-split-emblem"
      >
        <SplitpostReactionIcon className="size-7" />
      </span>
    </div>
  )
}

/** The original's picture or video in the mint section: shown, never copied, opening the original's own page. */
function OriginalMedia({ original }: { original: ReactionOriginal }) {
  const media = original.media
  if (!media || (media.kind !== 'photo' && media.kind !== 'video')) return null
  const thumb = { id: original.id, media } as Post
  return (
    <Link
      to={`/app/post/${original.id}`}
      className={clsx('relative mt-3 block w-full overflow-hidden rounded-media bg-surface-media', REACTION_MEDIA_FRAME)}
      style={reactionMediaStyle(immersiveAspect(media.width, media.height))}
      data-testid="reaction-original-media"
      data-kind={media.kind}
    >
      <span className="sr-only">{media.kind === 'video' ? `Watch ${original.author.displayName}'s original video` : `Open ${original.author.displayName}'s original photo`}</span>
      {media.kind === 'photo' ? <PhotoThumb post={thumb} /> : <VideoThumb post={thumb} />}
      {media.kind === 'video' && (
        <span className="absolute left-1/2 top-1/2 grid size-14 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-scrim text-on-media backdrop-blur-sm" aria-hidden="true">
          <Play className="ml-0.5 size-7 fill-current" />
        </span>
      )}
    </Link>
  )
}

/**
 * SP-PRODUCT-005C: the mint section's body when the original is no longer live: the kept original (unlinked: its page
 * is gone), the authorless snapshot, or the neutral removed line.
 */
function PermanenceSection({ perm }: { perm: NonNullable<ReturnType<typeof usePermanenceDisplay>> }) {
  if (perm.kind === 'removed') return <PermanenceNote display={perm} className="mt-3" />
  const kept = perm.kind === 'kept'
  const snap = kept ? perm.original : perm.former
  return (
    <>
      <KeptCaption body={snap.body} />
      <KeptMedia id={snap.id} media={snap.media} creditName={kept ? perm.original.author.displayName : 'a former member'} />
      <PermanenceNote display={perm} className="mt-3" />
    </>
  )
}

type CardProps = {
  post: Post
  reaction: PostReaction
  body: string
  editing: boolean
  /** The post's "···" menu (report, or edit and delete for your own). */
  menu: ReactNode
  /** The post's time, linking to its page where it should. */
  when: ReactNode
  /** The eye (views) where the layout has it in the panel. */
  views?: ReactNode
  inClique?: boolean
}

/** The reaction's own words (and picture or video, for a photo or video reaction to a text original). */
function ReactionWords({ post, body, editing }: { post: Post; body: string; editing: boolean }) {
  return (
    <>
      {body !== '' && !editing && (
        <p className="mt-2.5 whitespace-pre-wrap break-words text-subhead leading-snug text-pretty text-text-primary" data-testid="post-caption">
          <LinkedText text={body} />
        </p>
      )}
      {post.media?.kind === 'photo' && <PostPhoto post={post} />}
      {/* PostVideo keeps its own top margin, the same as PostPhoto's (SP-PRODUCT-007 media consistency). */}
      {post.media?.kind === 'video' && <PostVideo post={post} />}
    </>
  )
}

/** The Signature Split Card: the reaction first (cobalt tint), the original second (mint tint), one card. */
export function ReactionSplitCard(props: CardProps) {
  // Premium redesign, PR B (design_v3): the written reaction in the quiet, reaction-led style of PR A's header.
  return useDesignV3On() ? <ReactionSplitCardV3 {...props} /> : <ReactionSplitCardSignature {...props} />
}

/**
 * Premium redesign, PR B (design_v3): a written reaction (words to a text original) without the cobalt and mint tints,
 * the REACTION badge or the divider. The reaction-led header (one avatar, "Priya reacted to Marcus's post", the time and
 * the quiet 50/50 label, the menu), the reaction's words, then the original as a quiet quoted card (a hairline, the
 * card colour, its creator's small picture and name, its words). Same links, same states (kept, former, removed).
 */
function ReactionSplitCardV3({ post, reaction, body, editing, menu, when, views, inClique }: CardProps) {
  const perm = usePermanenceDisplay(reaction)
  const original = perm ? null : reaction.original
  const creator: MemberSummary | null = perm ? originalCreatorFor(reaction, perm) : (original?.author ?? reaction.originalCreator ?? null)
  return (
    <div className="mt-1" data-testid="reaction-split-card" data-design="v3" data-state={reaction.state} data-permanence={perm?.kind}>
      <ReactionAttribution post={post} reaction={reaction} when={when} menu={menu} inClique={inClique} />
      <TakeCommentLine postId={post.id} />
      <ReactionWords post={post} body={body} editing={editing} />
      {views && <div className="mt-2 flex">{views}</div>}
      <section
        className="sp3-quote"
        aria-label={creator ? `Original by ${creator.displayName}` : perm?.kind === 'former' ? 'Original by a former member' : 'Original post'}
        data-testid="reaction-split-original"
      >
        <p className="sp3-quote-by">
          {creator ? <MemberAvatarLink member={creator} size={24} ring="none" /> : null}
          {creator ? <Name member={creator} /> : <span>{perm?.kind === 'former' ? 'A former member' : 'Original post'}</span>}
          {original && (
            <Link to={`/app/post/${original.id}`} className="sp3-quote-when" data-testid="reaction-original-permalink">
              <When iso={original.createdAt} />
            </Link>
          )}
        </p>
        {perm ? (
          <PermanenceSection perm={perm} />
        ) : original ? (
          <>
            {original.body !== '' && (
              <Link to={`/app/post/${original.id}`} className="sp3-quote-text" data-testid="reaction-original">
                <span className="sr-only">Original post: </span>
                <span className="line-clamp-4 whitespace-pre-wrap break-words">{original.body}</span>
              </Link>
            )}
            <OriginalMedia original={original} />
          </>
        ) : (
          <p className="mt-2 text-meta text-text-secondary" data-testid="reaction-original-gone">
            Original no longer available
          </p>
        )}
      </section>
    </div>
  )
}

function ReactionSplitCardSignature({ post, reaction, body, editing, menu, when, views, inClique }: CardProps) {
  const split = useReactionSplit(post, reaction)
  // SP-PRODUCT-005C (reaction_permanence): the original's state when it is no longer live (null: as today).
  const perm = usePermanenceDisplay(reaction)
  const original = perm ? null : reaction.original
  const creator: MemberSummary | null = perm ? originalCreatorFor(reaction, perm) : (original?.author ?? reaction.originalCreator ?? null)
  return (
    <div className="-mx-2 mt-1" data-testid="reaction-split-card" data-state={reaction.state} data-permanence={perm?.kind}>
      <section className="rounded-t-card bg-reaction-tint px-4 pb-8 pt-3.5" aria-label={`Reaction by ${post.author.displayName}`} data-testid="reaction-split-reaction">
        <SectionByline member={post.author} badge={<ReactionBadge />} when={when} menu={menu} aside={split?.chip} ring={inClique} />
        {split?.panel}
        <TakeCommentLine postId={post.id} />
        <ReactionWords post={post} body={body} editing={editing} />
        {views && <div className="mt-2 flex">{views}</div>}
      </section>
      <SplitDivider />
      <section
        className="rounded-b-card bg-original-tint px-4 pb-4 pt-5"
        aria-label={creator ? `Original by ${creator.displayName}` : perm?.kind === 'former' ? 'Original by a former member' : 'Original post'}
        data-testid="reaction-split-original"
      >
        <SectionByline
          member={creator}
          badge={<OriginalBadge />}
          when={
            perm?.kind === 'kept' ? (
              <When iso={perm.original.createdAt} />
            ) : perm?.kind === 'former' ? (
              perm.former.createdAt ? <When iso={perm.former.createdAt} /> : null
            ) : original ? (
              <Link to={`/app/post/${original.id}`} className="hover:underline" data-testid="reaction-original-permalink">
                <When iso={original.createdAt} />
              </Link>
            ) : null
          }
        />
        {perm ? (
          <PermanenceSection perm={perm} />
        ) : original ? (
          <>
            {original.body !== '' && (
              <Link
                to={`/app/post/${original.id}`}
                className="mt-2.5 block rounded-input focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-edge"
                data-testid="reaction-original"
              >
                {/* WCAG 2.5.3: named by what it shows, with "Original post" read first. */}
                <span className="sr-only">Original post: </span>
                <span className="line-clamp-4 whitespace-pre-wrap break-words text-subhead leading-snug text-pretty text-text-primary">{original.body}</span>
              </Link>
            )}
            <OriginalMedia original={original} />
          </>
        ) : (
          <p className="mt-3 rounded-xl bg-surface-card/70 px-3.5 py-3 text-meta text-text-secondary ring-1 ring-border" data-testid="reaction-original-gone">
            Original no longer available
          </p>
        )}
      </section>
    </div>
  )
}

const firstNameOf = (name: string) => name.trim().split(/\s+/)[0] || name

/** A name in the design_v3 reaction line: the first name shown (cut short with an ellipsis), the full name read out. */
function ShortName({ member, className }: { member: MemberSummary; className?: string }) {
  const to = profilePath(member)
  const short = firstNameOf(member.displayName)
  return (
    <span className={clsx('sp3-rxh-name', className)} data-testid="reaction-name">
      {to ? (
        <Link to={to} aria-label={member.displayName} className="sp3-focus">
          {short}
        </Link>
      ) : (
        <>
          <span aria-hidden="true">{short}</span>
          <span className="sr-only">{member.displayName}</span>
        </>
      )}
    </span>
  )
}

/**
 * Premium redesign (design_v3, concept round 6): the reaction-led header. One avatar (the reactor's), one compact line
 * "Priya reacted to Lena's video" (names cut short with an ellipsis; the whole sentence with full names is the group's
 * accessible name and its tooltip), the time with the quiet 50/50 label (live_points only), and the menu. The 50/50
 * explanation, the menu and both profile links work as in the Floating header.
 */
function ReactionAttributionV3({ post, reaction, when, menu, inClique }: { post: Post; reaction: PostReaction; when: ReactNode; menu: ReactNode; inClique?: boolean }) {
  const split = useReactionSplit(post, reaction)
  const perm = usePermanenceDisplay(reaction)
  const creator: MemberSummary | null = perm ? originalCreatorFor(reaction, perm) : (reaction.original?.author ?? reaction.originalCreator ?? null)
  const kind = perm ? null : reaction.original?.media?.kind
  const noun = kind === 'video' ? 'video' : kind === 'photo' ? 'photo' : 'post'
  const full = creator ? `${post.author.displayName} reacted to ${creator.displayName}’s ${noun}` : `${post.author.displayName} reacted to a post`
  return (
    <>
      <header role="group" aria-label={full} title={full} className="sp3-rxh" data-testid="reaction-attribution-header" data-style="v3">
        <MemberAvatarLink member={post.author} size={36} ring={inClique ? 'clique' : 'none'} />
        <div className="sp3-rxh-text">
          <p className="sp3-rxh-line" data-testid="reaction-identity">
            <ShortName member={post.author} />
            <span className="sp3-rxh-to" data-testid="reaction-reacted-to">
              reacted to
            </span>
            {creator ? (
              <>
                <ShortName member={creator} />
                <span className="sp3-rxh-noun" data-testid="reaction-noun">
                  ’s {noun}
                </span>
              </>
            ) : (
              <span className="sp3-rxh-to">a post</span>
            )}
          </p>
          <div className="sp3-rxh-meta" data-testid="reaction-byline-row">
            <span className="sp3-rxh-when">{when}</span>
            {split && (
              <span className="sp3-rxh-aside" data-testid="reaction-byline-aside">
                {split.chip}
              </span>
            )}
          </div>
        </div>
        {menu}
      </header>
      {split?.panel}
    </>
  )
}

/** "Jordan Lee [reacted to] Mia Chen", with the two avatars overlapping (the reaction creator over the original's). */
export function ReactionAttribution(props: { post: Post; reaction: PostReaction; when: ReactNode; menu: ReactNode; inClique?: boolean }) {
  return useDesignV3On() ? <ReactionAttributionV3 {...props} /> : <ReactionAttributionFloating {...props} />
}

function ReactionAttributionFloating({ post, reaction, when, menu, inClique }: { post: Post; reaction: PostReaction; when: ReactNode; menu: ReactNode; inClique?: boolean }) {
  const split = useReactionSplit(post, reaction)
  const perm = usePermanenceDisplay(reaction)
  const creator: MemberSummary | null = perm ? originalCreatorFor(reaction, perm) : (reaction.original?.author ?? reaction.originalCreator ?? null)
  return (
    <>
      {/* SP-PRODUCT-005 UI corrections: the "reacted to" identity keeps the whole first line; the 50/50 Split indicator
          (live_points only) sits at the right end of the "@username · 2h ago" line, justified apart from it, so the two
          never overlap; where both do not fit the chip wraps, so neither the names nor the time are cut (down to 320px). */}
      {/* SP-PRODUCT-007 refinements (Floating, founder approved): larger overlapping portraits with an ivory ring, the
          editorial "Jordan reacted to Maya" in the display face, and the Splitpost reaction symbol before the menu. */}
      <header className="grid grid-cols-[auto_minmax(0,1fr)_auto_auto] items-center gap-2.5" data-testid="reaction-attribution-header" data-style="floating">
        <span className="flex shrink-0 items-center" data-testid="reaction-avatars">
          <span className="relative z-10 rounded-full ring-[3px] ring-surface-card">
            <MemberAvatarLink member={post.author} size={44} ring={inClique ? 'clique' : 'none'} />
          </span>
          {creator && (
            <span className="-ml-2.5 rounded-full ring-[3px] ring-surface-card">
              <MemberAvatarLink member={creator} size={44} />
            </span>
          )}
        </span>
        <div className="min-w-0">
          {/* Wraps rather than cutting names short; a name longer than the whole line is truncated. */}
          <p className="flex min-w-0 flex-wrap items-baseline gap-x-1.5 gap-y-0 font-display text-subhead leading-tight" data-testid="reaction-identity">
            <Name member={post.author} className="max-w-full" editorial />
            <span className="shrink-0 text-text-primary" data-testid="reaction-reacted-to">
              reacted to
            </span>
            {creator ? <Name member={creator} className="max-w-full" editorial /> : <span className="shrink-0 text-text-secondary">a post</span>}
          </p>
          {split ? (
            <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-2" data-testid="reaction-byline-row">
              {/* The username and time keep their full width; where the chip no longer fits beside them it wraps to the
                  right end of a line of its own rather than cutting the time short. */}
              <div className="min-w-0 max-w-full shrink-0">
                <Meta member={post.author} when={when} />
              </div>
              <span className="-my-2 ml-auto flex shrink-0 items-center" data-testid="reaction-byline-aside">
                {split.chip}
              </span>
            </div>
          ) : (
            <Meta member={post.author} when={when} />
          )}
        </div>
        <span className="grid size-11 shrink-0 place-items-center" data-testid="reaction-symbol" title="Splitpost reaction">
          <SplitpostReactionIcon className="size-7" />
        </span>
        {menu}
      </header>
      {split?.panel}
    </>
  )
}

/** A post's picture, or its video's poster, filling its frame. */
function MediaThumb({ post }: { post: Post }) {
  return post.media?.kind === 'video' ? <VideoThumb post={post} /> : <PhotoThumb post={post} />
}

/**
 * Words written to a visual original (SP-PRODUCT-007 refinements, Floating): the original as the main picture, labelled
 * "Original · Maya" and opening its own page, then the reaction's words under it as its caption.
 */
function WrittenToVisual({ original }: { original: ReactionOriginal }) {
  const media = original.media!
  const thumb = { id: original.id, media } as Post
  const originalFirst = original.author.displayName.trim().split(/\s+/)[0] || original.author.displayName
  return (
    <Link
      to={`/app/post/${original.id}`}
      className={clsx('relative block w-full overflow-hidden rounded-media bg-surface-media', REACTION_MEDIA_FRAME)}
      style={reactionMediaStyle(immersiveAspect(media.width, media.height))}
      data-testid="reaction-original-media"
      data-kind={media.kind}
    >
      <span className="sr-only">{media.kind === 'video' ? `Watch ${original.author.displayName}'s original video` : `Open ${original.author.displayName}'s original photo`}</span>
      <MediaThumb post={thumb} />
      <span className="absolute left-3 top-3 max-w-[60%] truncate rounded-full bg-scrim px-2.5 py-1 text-caption font-semibold leading-none text-on-media backdrop-blur-sm" aria-hidden="true" data-testid="reaction-original-credit">
        Original · {originalFirst}
      </span>
      {media.kind === 'video' && (
        <span className="absolute left-1/2 top-1/2 grid size-14 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-scrim text-on-media backdrop-blur-sm" aria-hidden="true">
          <Play className="ml-0.5 size-7 fill-current" />
        </span>
      )}
    </Link>
  )
}

/** Photo on photo: the original as the main picture, the reaction's photo in a floating window; a tap swaps them. */
export function ReactionPhotoPair({ post, original, kept = false }: { post: Post; original: ReactionOriginal; kept?: boolean }) {
  const [swapped, setSwapped] = useState(false)
  const media = original.media!
  const ownPost = { id: post.id, media: post.media } as Post
  const originalPost = { id: original.id, media } as Post
  const reactorFirst = post.author.displayName.trim().split(/\s+/)[0] || post.author.displayName
  const originalFirst = original.author.displayName.trim().split(/\s+/)[0] || original.author.displayName
  const label = 'truncate rounded-full py-1 text-caption font-semibold leading-none'
  const scrimLabel = clsx(label, 'bg-scrim text-on-media backdrop-blur-sm')
  const main = swapped ? ownPost : originalPost
  const small = swapped ? originalPost : ownPost
  const swapLabel = swapped ? `Show ${original.author.displayName}'s photo larger` : `Show ${post.author.displayName}'s photo larger`
  return (
    <div className="grid gap-1" data-testid="reaction-photo-pair" data-primary={swapped ? 'reaction' : 'original'}>
      <div
        className={clsx('relative mt-3 w-full overflow-hidden rounded-media bg-surface-media', REACTION_MEDIA_FRAME)}
        style={reactionMediaStyle(immersiveAspect(media.width, media.height))}
        data-testid="reaction-frame"
      >
        <MediaThumb post={main} />
        <p className={clsx('absolute left-3 top-3 max-w-[60%] px-2.5', scrimLabel)} data-testid="reaction-original-credit">
          {swapped ? `Reaction · ${reactorFirst}` : `Original · ${originalFirst}`}
        </p>
        {/* SP-PRODUCT-007 refinements (Floating): a refined ivory border, and the window's label in full. */}
        <div className={clsx('absolute bottom-3 right-3 z-10 aspect-[4/5] h-[64%] max-w-[42%] overflow-hidden bg-surface-media shadow-lg', FLOATING_WINDOW)} data-testid="reaction-own" data-position="small">
          <MediaThumb post={small} />
          <p className={clsx('absolute bottom-1.5 left-1.5 max-w-[calc(100%-0.75rem)] px-2', swapped ? scrimLabel : clsx(label, FLOATING_LABEL))} aria-hidden="true" data-testid="reaction-own-credit">
            {swapped ? `Original · ${originalFirst}` : `Reaction · ${reactorFirst}`}
          </p>
          <button
            type="button"
            onClick={() => setSwapped((s) => !s)}
            aria-label={swapLabel}
            title={swapLabel}
            className="absolute inset-0 rounded-2xl focus-visible:outline-[2.5px] focus-visible:outline-offset-[-2px] focus-visible:outline-on-media"
            data-testid="reaction-swap"
          >
            <span className="absolute left-2 top-2 grid size-7 place-items-center rounded-full bg-scrim text-on-media backdrop-blur-sm" aria-hidden="true" data-testid="reaction-swap-mark">
              <ArrowLeftRight className="size-3.5" />
            </span>
          </button>
        </div>
      </div>
      {/* SP-PRODUCT-005C: a kept original has no page of its own any more. */}
      {!kept && (
        <Link to={`/app/post/${original.id}`} className="inline-flex min-h-11 items-center text-meta font-semibold text-sp-link hover:underline" data-testid="watch-original">
          View {original.author.displayName}&apos;s original
        </Link>
      )}
    </div>
  )
}

/**
 * A reaction post's body with reaction_identity on: the Signature Split Card or the immersive presentation, chosen by
 * what the reaction is. `children` follows the card (tags, the loyalty line); the post's interaction row comes after.
 */
export function ReactionPostView(props: CardProps) {
  const { post, reaction, body, editing, menu, when, inClique } = props
  const pieces = useTakePieces(post.id, true)
  const takeV2 = useFeaturesState()?.takeV2 === true
  // Premium redesign (design_v3): a recorded reaction leads with the reaction, the original as the small inset.
  const v3 = useDesignV3On()
  const layout = reactionLayout(post, reaction, pieces, takeV2)
  // SP-PRODUCT-005C: the original's state when it is no longer live (null: as today, whatever the switch).
  const perm = usePermanenceDisplay(reaction)
  if (layout === 'split' || (layout === 'written-visual' && perm)) return <ReactionSplitCard {...props} />
  const original = perm && perm.kind !== 'kept' ? null : reaction.original
  const creditName = perm && perm.kind !== 'kept' ? 'its creator' : (original?.author.displayName ?? reaction.originalCreator?.displayName ?? 'its creator')
  return (
    <div data-testid="reaction-immersive" data-layout={layout} data-state={reaction.state} data-permanence={perm?.kind}>
      <ReactionAttribution post={post} reaction={reaction} when={when} menu={menu} inClique={inClique} />
      <TakeCommentLine postId={post.id} />
      {/* SP-PRODUCT-007 refinements (Floating): the media first, the caption underneath it. */}
      <div className="mt-3">
        {layout === 'recorded' && pieces ? (
          <RecordedReaction takeId={post.id} original={original} pieces={pieces} creditName={creditName} reactorName={post.author.displayName} identity leadWithReaction={v3} />
        ) : layout === 'written' && pieces ? (
          <WrittenReaction original={original} text={pieces[0].text ?? ''} atMs={pieces[0].atMs ?? 0} creditName={creditName} reactorName={post.author.displayName} identity />
        ) : layout === 'sequenced' && pieces ? (
          <SequencedTake takeId={post.id} original={original} pieces={pieces} creditName={creditName} immersive />
        ) : layout === 'written-visual' && original ? (
          <WrittenToVisual original={original} />
        ) : original ? (
          <ReactionPhotoPair post={post} original={original} kept={perm?.kind === 'kept'} />
        ) : null}
      </div>
      {body !== '' && !editing && (
        <p className="mt-2.5 whitespace-pre-wrap break-words text-subhead leading-snug text-pretty text-text-primary" data-testid="post-caption">
          <LinkedText text={body} />
        </p>
      )}
      {perm && (perm.kind === 'former' ? <div className="mt-3"><PermanenceOriginalBlock display={perm} /></div> : <PermanenceNote display={perm} className="mt-3" />)}
      {props.views && <div className="mt-1 flex">{props.views}</div>}
    </div>
  )
}
