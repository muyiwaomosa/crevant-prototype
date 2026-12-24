import { useEffect, useRef, useState, type ReactNode } from 'react'
import clsx from 'clsx'
import { Link, useLocation } from 'react-router-dom'
import { BarChart3, Bookmark, Camera, ChevronDown, ChevronRight, Grid2x2, Link2, MessageSquareHeart, MoreHorizontal, Pencil, Repeat2, Settings, Share, Share2 } from 'lucide-react'
import { buttonClass, useToast } from '../components/ui'
import { formatCompact, formatNumber } from '../lib/format'
import { websiteLabel, type Member, type MemberPostCounts, type ProfileDetails } from './api'
import { RelationshipButtons } from './components'
import { OfficialProfileActions } from './official'
import { OfficialBadge, useIsOfficial } from './officialContext'
import { SampleCreatorBadge, SampleCreatorDisclosure } from './sampleCreators'
import { CreatorTopicChips, MoreAboutMe, usePublicCreatorInfo } from './profileIdentity'
import { AvatarEditor, PictureAvatar, PictureCameraButton, useHasPicture } from './avatars'
import { LevelBadge, MemberConnectionPanel, useMemberConnection } from './connection'
import { cliqueSinceLabel, useCliqueAddedAt } from './cliqueSince'
import { objectPosition, useCoverLink } from './covers'
import { useFeatures } from './onboarding'
import { BackButton, useUx13 } from './navigation'
import { featureFor, useFeedbackAccess } from './feedback'
import { RepostMuteButton } from './relationships'
import { ReportButton } from './moderation'
import { BlockButton } from './governance'
import { SplitpostReactionIcon } from './reactionIcon'
import { SupportCreatorButton } from './supportCreator'
import './profileSignature.css'
import { HeaderLead, useHeaderLead } from './headerLead'
import { useDesignV3On } from './designV2'
import { useAppApi } from './AppApiContext'

/**
 * SP-PRODUCT-006A "Signature" profile, replaced in place by SP-PRODUCT-007 "Porcelain" (007E, one profile layout),
 * with design_v2 on.
 *
 * On the page's own ground: the centred portrait (over the member's cover, where they have one), the name in the
 * display face with its badges, @username, the bio, why follow and the website; then the aligned counts (Posts,
 * Followers, Following), the actions and the tabs. Share and the menu sit at the top right; Back (on someone else's
 * profile) at the top left, or in the header's row on phones.
 *
 * Visitors: Follow, "+ Clique" (the existing follow and Clique logic, limits and eligibility) and Support, which opens
 * the nonfinancial Support sheet (supportCreator.tsx: follow, Clique, share and browse; no payment of any kind). The
 * menu holds Mute reposts, Report and Block (no paid Support option: removed by the founder, Dec 23).
 * Owners: Edit profile, Share and Insights (the Insights page, with the founder's Control Center for the founder,
 * under today's checks); the menu holds Settings and Help Shape Splitpost.
 */

/** Share profile: the share sheet where there is one, else the link is copied. */
export function useShareProfile(member: Member) {
  const toast = useToast()
  return async function share() {
    const url = `${window.location.origin}/app/u/${member.username}`
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: `${member.displayName} on Splitpost`,
          url,
        })
        return
      } catch (e) {
        if (e instanceof DOMException && e.name === 'AbortError') return
      }
    }
    try {
      await navigator.clipboard.writeText(url)
      toast({
        tone: 'success',
        title: 'Profile link copied',
        body: member.isMe ? 'Members of Splitpost can open it to see your profile.' : `Members of Splitpost can open it to see ${member.displayName}'s profile.`,
      })
    } catch {
      toast({ tone: 'warn', title: "Couldn't copy the link", body: url })
    }
  }
}

/** Posts, Followers, Following: the Signature order. Posts as the tabs count them where the server has it. */
export function signatureCounts(member: Member, postCounts?: MemberPostCounts | null): Array<[string, number]> {
  return [
    ['Posts', postCounts ? postCounts.originals + postCounts.reactions : member.postCount],
    ['Followers', member.followerCount],
    ['Following', member.followingCount],
  ]
}

export function SignatureProfileHeader({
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
  /** Shows the Posts tab and brings it into view (Support's "See their posts"). */
  onSeePosts: () => void
  /** Shows the Reactions tab, where the profile has one (Support's "See their reactions"). */
  onSeeReactions?: () => void
}) {
  const ux = useUx13()
  const features = useFeatures()
  const listsOpen = features.followLists === true && (member.isMe || features.followListsPublic === true)
  const listOf: Record<string, string> = { Followers: 'followers', Following: 'following' }
  const connection = useMemberConnection(member.id)
  const clique = !member.isMe && member.inMyClique
  const cliqueAddedAt = useCliqueAddedAt(member.id, clique)
  const cliqueSince = clique && cliqueAddedAt ? cliqueSinceLabel(cliqueAddedAt) : null
  const official = useIsOfficial(member.id)
  const creator = usePublicCreatorInfo(member.id)
  const hasPicture = useHasPicture(member.id)
  const [photo, setPhoto] = useState(false)
  const share = useShareProfile(member)
  const bio = details?.bio?.trim() || null
  const followReason = details?.followReason?.trim() || null
  const counts = signatureCounts(member, postCounts)
  const ownName = member.isMe ? 'Share profile' : `Share ${member.displayName}'s profile`
  const lead = useHeaderLead()
  // Premium redesign, PR B (design_v3): the name once and @username once, the bio, the counts, "Followed by" (someone
  // else's profile), the actions; your own profile adds Help & support, someone else's a quiet Support card (no button).
  const v3 = useDesignV3On()
  const bandTools = (
    <div className="flex items-center gap-0.5">
      <button type="button" onClick={() => void share()} aria-label={ownName} title={ownName} className="sig-band-icon" data-testid="profile-band-share">
        <Share className="size-[22px]" strokeWidth={2} aria-hidden="true" />
      </button>
      {member.isMe ? <OwnerMenu /> : <VisitorMenu member={member} onChange={onChange} />}
    </div>
  )

  return (
    <header data-testid="profile-header" data-design="signature" data-design-v3={v3 ? 'on' : undefined} data-layout="centred" className="relative">
      <div className="sig-sheet relative -mx-3 -mt-3 px-4 pb-1 pt-2" data-testid="profile-identity-block">
        {lead
          ? // One compact header on phones: Back stands in the header's row before the wordmark.
            ux.navigation &&
            !member.isMe && (
              <HeaderLead slot={lead}>
                <BackButton parent="/app/discover" className="sig-band-icon -ml-1 size-11! bg-transparent! text-on-header!" />
              </HeaderLead>
            )
          : ux.navigation && !member.isMe && <BackButton parent="/app/discover" className="sig-band-icon absolute left-2 top-2 z-10 size-11!" />}
        {/* Share and the menu at the top right, beside the portrait (never above it, so no empty row). */}
        <div className="absolute right-2 top-2 z-10">{bandTools}</div>
        <ProfileCover id={member.id} name={member.displayName} />
        <div className="relative flex flex-col items-center text-center">
          <div className="relative" data-testid="profile-picture">
            <span className="sig-ring block">
              {member.isMe && !official ? (
                // A tap on the picture opens the sheet too; keyboards and screen readers have the camera button.
                <span className="block cursor-pointer rounded-full" onClick={() => setPhoto(true)} data-testid="profile-picture-open">
                  <PictureAvatar id={member.id} name={member.displayName} size={104} />
                </span>
              ) : (
                <PictureAvatar id={member.id} name={member.displayName} size={104} />
              )}
            </span>
            {member.isMe && !official && <PictureCameraButton onClick={() => setPhoto(true)} hasPicture={hasPicture === true} className="absolute -bottom-1 -right-1.5" />}
          </div>
          <div className="mt-3 flex w-full min-w-0 flex-col items-center" data-testid="profile-identity">
            <div className="flex min-w-0 max-w-full flex-wrap items-center justify-center gap-x-2 gap-y-1">
              <h1 className="sig-ink min-w-0 max-w-full break-words font-display text-title-lg leading-[1.1] tracking-[-0.01em] tab:text-display">
                {member.displayName}
              </h1>
              <OfficialBadge memberId={member.id} size="sm" />
              <SampleCreatorBadge memberId={member.id} size="sm" />
              {!ux.layout && <LevelBadge c={connection} memberId={member.id} />}
            </div>
            <p className="sig-muted mt-0.5 max-w-full break-all text-body font-medium">@{member.username}</p>
            {cliqueSince && (
              <p className="sig-ink mt-1 inline-flex items-center gap-1.5 text-meta font-semibold" data-testid="profile-clique-since">
                <span aria-hidden="true" className="sig-mark-mint size-2 rounded-full" />
                {cliqueSince}
              </p>
            )}
            {(bio || followReason || website) && (
              <div className="mt-2 grid max-w-[36ch] justify-items-center gap-1" data-testid="member-about">
                {bio && <p className="sig-ink whitespace-pre-line text-meta leading-snug tab:text-body">{bio}</p>}
                {followReason && (
                  <p className="sig-muted text-meta leading-snug" data-testid="member-follow-reason">
                    <span className="sr-only">Why follow: </span>
                    {followReason}
                  </p>
                )}
                {website && (
                  <a
                    href={website}
                    target="_blank"
                    rel="nofollow ugc noopener noreferrer"
                    className="sig-accent inline-flex min-h-8 max-w-full items-center gap-1.5 text-meta font-semibold underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-[var(--sig-accent)]"
                    data-testid="member-website"
                  >
                    <Link2 className="size-4 shrink-0" aria-hidden="true" />
                    <span className="truncate">{websiteLabel(website)}</span>
                  </a>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
      <div className="sig-sheet relative -mx-3 px-4 pt-3">
        <div className="grid gap-4">
          <SampleCreatorDisclosure memberId={member.id} />
          <SignatureStats counts={counts} username={member.username} open={(label) => (listsOpen ? (listOf[label] ?? null) : null)} />
          {v3 && !member.isMe && listsOpen && <FollowedBy memberId={member.id} />}
          {!ux.layout && <MemberConnectionPanel c={connection} name={member.displayName} />}
          <div className="grid gap-2" data-testid="profile-actions" data-context={member.isMe ? 'owner' : 'visitor'}>
            {member.isMe ? (
              <OwnerActions member={member} onShare={share} />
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
                extra={
                  v3 ? undefined : (
                    <SupportCreatorButton
                      creator={member}
                      onChange={onChange}
                      onShare={share}
                      onSeePosts={onSeePosts}
                      onSeeReactions={onSeeReactions}
                      className="w-full"
                    />
                  )
                }
              />
            )}
            {v3 && member.isMe && <HelpAndSupport />}
            {/* As on the classic profile: with ux13_layout your own profile has no "Add profile picture" (FA-01); the camera
                on the picture stays. */}
            {member.isMe && !ux.layout && !official && hasPicture === false && (
              <button type="button" onClick={() => setPhoto(true)} aria-haspopup="dialog" className={clsx(buttonClass('tint'), 'min-h-11 w-full')} data-testid="profile-add-picture">
                <Camera className="h-4 w-4" aria-hidden="true" /> Add profile picture
              </button>
            )}
          </div>
          <CreatorTopicChips topics={creator.topics} name={member.isMe ? 'you' : member.displayName} />
          <MoreAboutMe info={creator} />
          {v3 && !member.isMe && !official && <SupportCard name={member.displayName} />}
        </div>
      </div>
      {photo && <AvatarEditor open hasPicture={hasPicture === true} onClose={() => setPhoto(false)} />}
    </header>
  )
}

/**
 * PR B (design_v3): who among the people the member follows also follows this profile, from the first page of its
 * followers list (app_member_follow_list, which says whether the member follows each one). Names two at most; nothing
 * while it loads, on an error, or when none of them follows this profile. Only where the lists are open.
 */
function FollowedBy({ memberId }: { memberId: string }) {
  const api = useAppApi()
  const [names, setNames] = useState<string[] | null>(null)
  useEffect(() => {
    let live = true
    setNames(null)
    api
      .followList(memberId, 'followers')
      .then((xs) => live && setNames((xs ?? []).filter((x) => x.followedByMe).map((x) => x.displayName)))
      .catch(() => live && setNames(null))
    return () => {
      live = false
    }
  }, [api, memberId])
  if (!names || names.length === 0) return null
  return (
    <p className="sp3-followed-by" data-testid="profile-followed-by">
      {followedByLine(names)}
    </p>
  )
}

/** "Followed by Ava", "Followed by Ava and Leo", "Followed by Ava, Leo and others you follow". */
export function followedByLine(names: string[]): string {
  if (names.length === 1) return `Followed by ${names[0]}`
  if (names.length === 2) return `Followed by ${names[0]} and ${names[1]}`
  return `Followed by ${names[0]}, ${names[1]} and others you follow`
}

/**
 * PR B (design_v3): your own profile's one Help & support row, opening a short list of the app's existing places: the
 * Help centre, Contact support and Report a problem (the feedback form, only where it is available to the member).
 */
export function HelpAndSupport() {
  const [open, setOpen] = useState(false)
  const { available } = useFeedbackAccess()
  const listId = 'sp3-help-list'
  return (
    <div className="sp3-help" data-testid="v3-help">
      <button type="button" className="sp3-help-row" aria-expanded={open} aria-controls={listId} onClick={() => setOpen((o) => !o)} data-testid="v3-help-toggle">
        <span>Help &amp; support</span>
        <ChevronDown className="sp3-chevron size-5" aria-hidden="true" />
      </button>
      <ul id={listId} hidden={!open} className="sp3-help-list" data-testid="v3-help-list">
        <li>
          <Link to="/app/help" className="sp3-help-item" data-testid="v3-help-centre">
            Help centre
            <ChevronRight className="size-5" aria-hidden="true" />
          </Link>
        </li>
        {available && (
          <li>
            <Link to="/app/feedback" state={{ feedbackFrom: 'other' }} className="sp3-help-item" data-testid="v3-help-contact">
              Contact support
              <ChevronRight className="size-5" aria-hidden="true" />
            </Link>
          </li>
        )}
        {available && (
          <li>
            <Link to="/app/feedback" state={{ feedbackFrom: 'other' }} className="sp3-help-item" data-testid="v3-help-report">
              Report a problem
              <ChevronRight className="size-5" aria-hidden="true" />
            </Link>
          </li>
        )}
      </ul>
    </div>
  )
}

/**
 * PR B (design_v3): a quiet card on someone else's profile. Words only: no button, no price, no payment and no date;
 * nothing is sent or stored. Labelled as a prototype.
 */
export function SupportCard({ name }: { name: string }) {
  return (
    <section className="sp3-support" aria-labelledby="sp3-support-title" data-testid="v3-support-card">
      <h2 id="sp3-support-title" className="sp3-support-title">
        Support {name}
      </h2>
      <p className="sp3-support-text">A way to show your support for creators you love is coming soon.</p>
      <p className="sp3-support-note" data-testid="v3-support-note">
        Prototype: Support is not available yet.
      </p>
    </section>
  )
}

/**
 * A custom cover (profile_covers), where the member has one: a short rounded banner the centred portrait overlaps,
 * so the cover stays without a coloured band on the page.
 */
function ProfileCover({ id, name }: { id: string; name: string }) {
  const link = useCoverLink(id)
  const [failed, setFailed] = useState<string | null>(null)
  if (!link || failed === link.url) return null
  return (
    <div className="sig-soft relative -mx-1 mb-[-52px] h-[120px] overflow-hidden rounded-[20px] tab:h-[160px]" data-testid="profile-cover">
      <img
        src={link.url}
        alt={`Cover image for ${name}`}
        className="absolute inset-0 h-full w-full object-cover"
        style={{ objectPosition: objectPosition(link.focalX, link.focalY) }}
        onError={() => setFailed(link.url)}
        data-testid="custom-cover"
        draggable={false}
      />
    </div>
  )
}

/** Equal columns, number over label, compact large numbers (24.8K) with the exact figure for assistive technology. */
function SignatureStats({ counts, username, open }: { counts: Array<[string, number]>; username: string; open: (label: string) => string | null }) {
  return (
    <dl className="grid w-full auto-cols-fr grid-flow-col" data-testid="profile-counts" data-layout="columns">
      {counts.map(([label, value], i) => {
        const shown = formatCompact(value)
        const exact = formatNumber(value)
        const list = open(label)
        return (
          <div key={label} className={clsx('sig-line flex min-w-0 flex-col-reverse items-center px-1 text-center', i > 0 && 'border-l')} data-testid="profile-stat">
            <dt className="sig-muted mt-1 truncate text-meta leading-tight">{label}</dt>
            <dd className="sig-ink flex h-7 items-center justify-center font-display text-title font-extrabold tabular-nums leading-none">
              {list ? (
                <Link
                  to={`/app/u/${username}/${list}`}
                  className="relative inline-flex h-7 items-center rounded-input after:absolute after:-inset-x-3 after:-inset-y-2 after:content-[''] hover:underline hover:underline-offset-4"
                  aria-label={`${exact} ${label.toLowerCase()}, see the list`}
                  data-testid={`profile-${list}-link`}
                >
                  {shown}
                </Link>
              ) : shown === exact ? (
                shown
              ) : (
                <>
                  <span aria-hidden="true">{shown}</span>
                  <span className="sr-only">{exact}</span>
                </>
              )}
            </dd>
          </div>
        )
      })}
    </dl>
  )
}

/**
 * Your own profile: Edit profile, Share and Insights (SP-PRODUCT-007: "Creator Insights" is now "Insights"), one row
 * of three where the labels fit (never a wrapped label; the row wraps on narrow screens with large text instead).
 */
function OwnerActions({ member, onShare }: { member: Member; onShare: () => Promise<void> }) {
  const wrap = 'sig-btn sig-btn-wrap'
  return (
    <div className="sig-owner-actions" data-testid="profile-owner-actions">
      <Link to="/app/profile?edit=1" className={clsx(wrap, 'sig-btn-primary')} data-testid="profile-edit">
        <Pencil className="size-4 shrink-0" aria-hidden="true" /> Edit profile
      </Link>
      <button type="button" onClick={() => void onShare()} className={clsx(wrap, 'sig-btn-quiet')} data-testid="profile-share">
        <Share2 className="size-4 shrink-0" aria-hidden="true" /> Share<span className="sr-only">{member.isMe ? ' profile' : ` ${member.displayName}'s profile`}</span>
      </button>
      {/* What the header's Insights opened: /app/insights, whose own checks give the founder the Control Center. */}
      <Link to="/app/insights" className={clsx(wrap, 'sig-btn-quiet')} data-testid="profile-insights">
        <BarChart3 className="size-4 shrink-0" aria-hidden="true" /> Insights
      </Link>
    </div>
  )
}

/** A menu on the band: opens under its button; Escape or a tap outside closes it (not a tap inside a sheet it opened). */
function BandMenu({ label, testId, menuTestId, children }: { label: string; testId: string; menuTestId: string; children: (close: () => void) => ReactNode }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (document.querySelector('[data-sheet-layer]')) return
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !ref.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', close)
    return () => {
      document.removeEventListener('mousedown', close)
      document.removeEventListener('keydown', close)
    }
  }, [open])
  return (
    <div ref={ref} className="relative">
      <button type="button" aria-expanded={open} aria-label={label} title={label} onClick={() => setOpen((o) => !o)} className="sig-band-icon" data-testid={testId}>
        <MoreHorizontal className="size-6" strokeWidth={2} aria-hidden="true" />
      </button>
      {open && (
        <div
          className="absolute right-0 z-30 mt-1 flex min-w-52 flex-col items-stretch gap-1 rounded-2xl bg-surface-elevated p-2 text-left text-ink-900 shadow-lg ring-1 ring-border"
          data-testid={menuTestId}
        >
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  )
}

/** Someone else's profile: Mute reposts, Report and Block (the paid Support option is gone, SP-PRODUCT-007). */
function VisitorMenu({ member, onChange }: { member: Member; onChange: () => Promise<void> }) {
  return (
    <BandMenu label={`More options for ${member.displayName}`} testId="profile-more-button" menuTestId="profile-more">
      {() => (
        <>
          {/* SP-PRODUCT-007: no paid Support option here; Support is the nonfinancial sheet beside Follow and + Clique. */}
          <RepostMuteButton member={member} />
          <ReportButton target="profile" targetId={member.id} name={member.displayName} />
          <BlockButton memberId={member.id} name={member.displayName} onBlocked={() => void onChange()} />
        </>
      )}
    </BandMenu>
  )
}

const MENU_ITEM = 'flex min-h-11 items-center gap-3 rounded-xl px-3 text-body font-semibold hover:bg-ink-100 focus-visible:outline-2 focus-visible:outline-brand-500'

/** Your own profile's menu: Settings and Help Shape Splitpost (where feedback exists), moved from the app header. */
function OwnerMenu() {
  const { available } = useFeedbackAccess()
  const { pathname } = useLocation()
  const from = featureFor(pathname)
  return (
    <BandMenu label="Profile menu" testId="profile-owner-menu" menuTestId="profile-owner-menu-items">
      {(close) => (
        <>
          <Link to="/app/settings" onClick={close} className={MENU_ITEM} data-testid="profile-menu-settings">
            <Settings className="size-5 shrink-0" aria-hidden="true" /> Settings
          </Link>
          {available && (
            <Link to="/app/feedback" state={from ? { feedbackFrom: from } : undefined} onClick={close} className={MENU_ITEM} data-testid="profile-menu-feedback">
              <MessageSquareHeart className="size-5 shrink-0" aria-hidden="true" /> Help Shape Splitpost
            </Link>
          )}
        </>
      )}
    </BandMenu>
  )
}

/** The Signature tabs' icons. */
export const SIGNATURE_TAB_ICONS = {
  posts: <Grid2x2 className="size-[18px] shrink-0" aria-hidden="true" />,
  reactions: <SplitpostReactionIcon className="size-[18px]" />,
  shared: <Repeat2 className="size-[18px] shrink-0" aria-hidden="true" />,
  saved: <Bookmark className="size-[18px] shrink-0" aria-hidden="true" />,
} as const
