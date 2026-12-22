import { useEffect, useRef, useState, type ReactNode } from 'react'
import clsx from 'clsx'
import { Link, useLocation } from 'react-router-dom'
import { BarChart3, Bookmark, Camera, Grid2x2, Link2, MessageSquareHeart, MoreHorizontal, Pencil, Repeat2, Settings, Share, Share2 } from 'lucide-react'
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
import { RepostMuteButton, SupportButton } from './relationships'
import { ReportButton } from './moderation'
import { BlockButton } from './governance'
import { SplitpostReactionIcon } from './reactionIcon'
import { SupportCreatorButton } from './supportPrototype'
import './profileSignature.css'
import { HeaderLead, useHeaderLead } from './headerLead'

/**
 * SP-PRODUCT-006A, Option C "Signature" profile (founder approved), with design_v2 on.
 *
 * A cobalt band: Back (on someone else's profile), Share and the menu; the circular picture in a mint ring with,
 * beside it in white, the name with its badges, @username, the bio and the website. A white sheet with rounded top
 * corners overlaps the band and holds the counts (Posts, Followers, Following), the actions, and then the tabs.
 *
 * Visitors: Follow, "+ Clique" (the existing follow and Clique logic, limits and eligibility) and, on Staging only, the
 * mint Support prototype; Support (membership interest), Mute reposts, Report and Block stay in the band's menu.
 * Owners: Edit Profile, Share Profile and Creator Insights (the Insights page, with the founder's Control Center for
 * the founder, under today's checks); the band's menu holds Settings and Help Shape Splitpost, which left the app
 * header. Nothing is removed: everything the earlier header had is here or in Edit profile.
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
}: {
  member: Member
  onChange: () => Promise<void>
  details: ProfileDetails | null | undefined
  website: string | null | undefined
  postCounts?: MemberPostCounts | null
  /** Shows the Posts tab and brings it into view (the Support preview's "See their posts"). */
  onSeePosts: () => void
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
  const bandTools = (
    <div className="flex items-center gap-0.5">
      <button type="button" onClick={() => void share()} aria-label={ownName} title={ownName} className="sig-band-icon" data-testid="profile-band-share">
        <Share className="size-[22px]" strokeWidth={2} aria-hidden="true" />
      </button>
      {member.isMe ? <OwnerMenu /> : <VisitorMenu member={member} onChange={onChange} />}
    </div>
  )

  return (
    <header data-testid="profile-header" data-design="signature" className="relative">
      <div data-sig-band="" className={clsx('sig-band relative -mx-3 -mt-3 overflow-hidden px-3 pb-[34px]', lead ? 'pt-2' : 'pt-1.5')} data-testid="profile-cover-band">
        <BandCover id={member.id} name={member.displayName} />
        {lead ? (
          // One compact header on phones: Back stands in the header's row before the wordmark ("← splitpost", as the
          // reference); Share and More sit at the top right of the identity, so no empty row is left above the picture.
          ux.navigation && !member.isMe && (
            <HeaderLead slot={lead}>
              <BackButton parent="/app/discover" className="sig-band-icon -ml-1 size-11! bg-transparent! text-white!" />
            </HeaderLead>
          )
        ) : (
          <div className="relative flex min-h-11 items-center justify-between gap-2">
            <div>{ux.navigation && !member.isMe && <BackButton parent="/app/discover" className="sig-band-icon size-11! bg-transparent! text-white!" />}</div>
            {bandTools}
          </div>
        )}
        <div className={clsx('relative flex items-start gap-3.5 px-1 tab:gap-5', !lead && 'mt-1')}>
          <div className="relative shrink-0" data-testid="profile-picture">
            <span className="sig-ring block">
              {member.isMe && !official ? (
                // A tap on the picture opens the sheet too; keyboards and screen readers have the camera button.
                <span className="block cursor-pointer rounded-full" onClick={() => setPhoto(true)} data-testid="profile-picture-open">
                  <PictureAvatar id={member.id} name={member.displayName} size={84} />
                </span>
              ) : (
                <PictureAvatar id={member.id} name={member.displayName} size={84} />
              )}
            </span>
            {member.isMe && !official && <PictureCameraButton onClick={() => setPhoto(true)} hasPicture={hasPicture === true} className="absolute -bottom-2 -right-2.5" />}
          </div>
          <div className="min-w-0 flex-1 border-l border-white/30 pl-3.5 tab:pl-5" data-testid="profile-identity">
            {lead && <div className="float-right -mr-2 -mt-1 ml-1">{bandTools}</div>}
            <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
              <h1 className="min-w-0 max-w-full break-words font-display text-title font-extrabold leading-[1.15] tracking-[-0.02em] text-white tab:text-title-lg">
                {member.displayName}
              </h1>
              <OfficialBadge memberId={member.id} size="sm" className="ring-1 ring-white" />
              <SampleCreatorBadge memberId={member.id} size="sm" />
              {!ux.layout && <LevelBadge c={connection} memberId={member.id} />}
            </div>
            <p className="mt-0.5 break-all text-body font-medium text-white/85">@{member.username}</p>
            {cliqueSince && (
              <p className="mt-1 inline-flex items-center gap-1.5 text-meta font-semibold text-white" data-testid="profile-clique-since">
                <span aria-hidden="true" className="sig-mark-mint size-2 rounded-full" />
                {cliqueSince}
              </p>
            )}
            {(bio || followReason || website) && (
              <div className="mt-1.5 grid gap-1" data-testid="member-about">
                {bio && <p className="text-meta leading-snug text-white tab:text-body">{bio}</p>}
                {followReason && (
                  <p className="text-meta leading-snug text-white/85" data-testid="member-follow-reason">
                    <span className="sr-only">Why follow: </span>
                    {followReason}
                  </p>
                )}
                {website && (
                  <a
                    href={website}
                    target="_blank"
                    rel="nofollow ugc noopener noreferrer"
                    className="inline-flex min-h-8 max-w-full items-center gap-1.5 text-meta font-semibold text-white underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-white"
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
      <div className="sig-sheet relative -mx-3 -mt-[18px] rounded-t-[20px] px-4 pt-4">
        <div className="grid gap-4">
          <SampleCreatorDisclosure memberId={member.id} />
          <SignatureStats counts={counts} username={member.username} open={(label) => (listsOpen ? (listOf[label] ?? null) : null)} />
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
                extra={<SupportCreatorButton creator={member} onShare={share} onEngage={onSeePosts} className="w-full" />}
              />
            )}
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
        </div>
      </div>
      {photo && <AvatarEditor open hasPicture={hasPicture === true} onClose={() => setPhoto(false)} />}
    </header>
  )
}

/** A custom cover (profile_covers), where the member has one: a texture under a cobalt veil, so white text stays AA. */
function BandCover({ id, name }: { id: string; name: string }) {
  const link = useCoverLink(id)
  const [failed, setFailed] = useState<string | null>(null)
  if (!link || failed === link.url) return null
  return (
    <>
      <img
        src={link.url}
        alt={`Cover image for ${name}`}
        className="absolute inset-0 h-full w-full object-cover"
        style={{ objectPosition: objectPosition(link.focalX, link.focalY) }}
        onError={() => setFailed(link.url)}
        data-testid="custom-cover"
        draggable={false}
      />
      <span aria-hidden="true" className="sig-band absolute inset-0 opacity-[0.86]" />
    </>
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

/** Your own profile: Edit Profile, Share Profile and Creator Insights; three equal buttons, or two over one on phones (never a wrapped label). */
function OwnerActions({ member, onShare }: { member: Member; onShare: () => Promise<void> }) {
  const wrap = 'sig-btn sig-btn-wrap w-full'
  return (
    <div className="sig-owner-actions" data-testid="profile-owner-actions">
      <Link to="/app/profile?edit=1" className={clsx(wrap, 'sig-btn-primary')} data-testid="profile-edit">
        <Pencil className="size-4 shrink-0" aria-hidden="true" /> Edit Profile
      </Link>
      <button type="button" onClick={() => void onShare()} className={clsx(wrap, 'sig-btn-quiet')} data-testid="profile-share">
        <Share2 className="size-4 shrink-0" aria-hidden="true" /> Share Profile<span className="sr-only">{member.isMe ? '' : ` ${member.displayName}`}</span>
      </button>
      {/* What the header's Insights opened: /app/insights, whose own checks give the founder the Control Center. */}
      <Link to="/app/insights" className={clsx(wrap, 'sig-btn-outline')} data-testid="profile-insights">
        <BarChart3 className="size-4 shrink-0" aria-hidden="true" /> Creator Insights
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

/** Someone else's profile: Support (today's membership interest), Mute reposts, Report and Block, as before. */
function VisitorMenu({ member, onChange }: { member: Member; onChange: () => Promise<void> }) {
  return (
    <BandMenu label={`More options for ${member.displayName}`} testId="profile-more-button" menuTestId="profile-more">
      {() => (
        <>
          <SupportButton creator={member} size="sm" />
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
