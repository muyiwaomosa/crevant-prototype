import clsx from 'clsx'
import { useEffect, useId, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { X } from 'lucide-react'
import type { MemberSummary, Post, PostMedia, PostReaction } from './api'
import { useMaybeMyProfile } from './AppApiContext'
import { useFeaturesState } from './onboarding'
import { MemberLink } from './components'
import { firstName, originalNoun, reactionWays, useOpenReaction } from './reactionChooser'
import { takePath } from './reactions'
import { useVideoStatus } from './video'
import { originalCreatorFor, permanenceDisplay, useReactionPermanenceOn } from './reactionPermanence'

/**
 * SP-PRODUCT-005B (reaction_identity, founder brief Dec 18): the Splitpost reaction mark and the identity a reaction
 * carries. With the switch on, the card's "React to this" pill becomes this icon in the action row, every reaction
 * says who reacted to whom, and a reaction's profile tile carries the mark. Off (or before the switch is known), none
 * of this renders and the app is exactly as before.
 *
 * SP-PRODUCT-005B, approved reaction design (founder screenshot, Dec 18; same switch; supersedes the 005B2 signature
 * frame): the mark is the branded two-bubble symbol in cobalt and mint, the one component used in every placement;
 * reaction posts are the Signature Split Card or the immersive presentation (reactionCard.tsx).
 *
 * Points: the 50/50 Split indicator and the note before publishing follow the ACTIVE engine. Only while live_points
 * is on (creator-side earning) do they mention a split; under today's engine creators and reaction authors earn
 * nothing from a reaction, so nothing here implies one.
 */

/** The switch as the app reads it (off while loading and before the migration). */
export function useReactionIdentityOn(): boolean {
  return useFeaturesState()?.reactionIdentity === true
}

/** SP-PRODUCT-005I (live_points): creator-side earning is live (off while loading, before the migration, and today). */
export function useLivePointsOn(): boolean {
  return useFeaturesState()?.livePoints === true
}

/**
 * SP-PRODUCT-005B (approved reaction design, Dec 18): the branded Splitpost reaction mark, the one source for every
 * placement (the interaction row, the split card's emblem, Activity rows, profile tiles, Discover marks and the
 * reaction screens). Two complementary speech bubbles: the cobalt one behind (upper left) and the mint one in front
 * (lower right), cut apart by a straight diagonal gap rising left to right, the Splitpost logo's stripe. The gap is
 * empty, so it is always the colour of whatever the mark sits on (white in light, navy in dark). Geometry is fixed on a
 * 24-unit grid and reads at 16 px. Colours come from the tokens (accent-fill: the official cobalt, lifted in dark;
 * mint), so it reads in either mode. Decorative: the control that carries it names itself ("React").
 */
const SPLIT_A = 20.2 // where the gap's centre line meets the left edge (24-unit grid)
const SPLIT_SLOPE = 0.68 // it rises this much per unit to the right
const SPLIT_HALF = 1 // half the gap, measured vertically
const splitY = (x: number, d: number) => (SPLIT_A - SPLIT_SLOPE * x + d).toFixed(2)
const BACK_CLIP = `0,0 24,0 24,${splitY(24, -SPLIT_HALF)} 0,${splitY(0, -SPLIT_HALF)}`
const FRONT_CLIP = `0,${splitY(0, SPLIT_HALF)} 24,${splitY(24, SPLIT_HALF)} 24,24 0,24`
const BACK_BUBBLE = 'M7.5 2.5h4.5a5.5 5.5 0 0 1 5.5 5.5v1a5.5 5.5 0 0 1-5.5 5.5H7.6L3.3 17.7l.4-3.9A5.5 5.5 0 0 1 2 9.5V8a5.5 5.5 0 0 1 5.5-5.5Z'
const FRONT_BUBBLE = 'M12.5 8h4.5a5.5 5.5 0 0 1 5.5 5.5v1A5.5 5.5 0 0 1 17 20h-4.9l-4.3 3.2.4-3.9A5.5 5.5 0 0 1 7 15v-1.5A5.5 5.5 0 0 1 12.5 8Z'

export function SplitpostReactionIcon({ className }: { className?: string }) {
  // Each mark has its own clip ids (a feed shows many); useId's punctuation isn't valid in url(#...).
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, '')
  return (
    <svg viewBox="0 0 24 24" className={clsx('shrink-0', className)} aria-hidden="true" focusable="false" data-testid="splitpost-reaction-icon">
      <defs>
        <clipPath id={`${id}-back`}>
          <polygon points={BACK_CLIP} />
        </clipPath>
        <clipPath id={`${id}-front`}>
          <polygon points={FRONT_CLIP} />
        </clipPath>
      </defs>
      {/* The cobalt bubble, behind, above the gap. */}
      <path d={BACK_BUBBLE} clipPath={`url(#${id}-back)`} className="fill-accent-fill" data-part="cobalt" />
      {/* The mint bubble, in front, below the gap. */}
      <path d={FRONT_BUBBLE} clipPath={`url(#${id}-front)`} className="fill-mint" data-part="mint" />
    </svg>
  )
}

/** The action-row control: 44x44, keyboard focusable, with a visible focus ring. */
const iconButtonClass =
  'inline-flex size-11 shrink-0 items-center justify-center rounded-xl transition-colors duration-150 ease-out hover:bg-ink-100/70 focus-visible:outline-[2.5px] focus-visible:outline-offset-2 focus-visible:outline-accent-edge'

/**
 * React, in the post's action row: the same conditions as the pill it replaces (the caller decides), and the same tap.
 * With take_v2 on it opens the reaction screen at once in its default way (Record, asking for the camera in this very
 * tap, else Upload, else Write), with Record, Upload and Write inside it; off, it is the link to today's reaction
 * screen. Exactly what ReactToThis does (reactionChooser.tsx).
 */
export function ReactionIconButton({ postId, authorName, media, onUse, className }: { postId: string; authorName: string; media: PostMedia | null | undefined; onUse?: () => void; className?: string }) {
  const f = useFeaturesState()
  const videos = useVideoStatus()?.enabled === true
  const openReaction = useOpenReaction()
  const icon = <SplitpostReactionIcon className="size-6" />
  const title = `React to ${authorName}'s ${originalNoun(media)}`
  if (f?.takeV2 !== true)
    return (
      <Link to={takePath(postId)} onClick={onUse} aria-label="React" title={title} className={clsx(iconButtonClass, className)} data-testid="react-icon">
        {icon}
      </Link>
    )
  return (
    <button
      type="button"
      onClick={() => {
        onUse?.()
        openReaction(postId, reactionWays(f, videos))
      }}
      aria-label="React"
      title={title}
      className={clsx(iconButtonClass, className)}
      data-testid="react-icon"
    >
      {icon}
    </button>
  )
}

export const REACTION_TIP_COPY = 'React with Splitpost: record, upload or write your take on this post.'
const tipKey = (account: string | undefined) => `splitpost.tip.reaction_icon.${account ?? 'device'}`

function tipSeen(account: string | undefined): boolean {
  try {
    return window.localStorage.getItem(tipKey(account)) === 'seen'
  } catch {
    return false
  }
}
function markTipSeen(account: string | undefined) {
  try {
    window.localStorage.setItem(tipKey(account), 'seen')
  } catch {
    // Storage unavailable: the tip may show once more on a later visit.
  }
  for (const fn of tipListeners) fn()
}

// One card at a time shows the tip (a feed has many React icons): the first to ask holds it until it goes away.
let tipHolder: symbol | null = null
const tipListeners = new Set<() => void>()

/** Remembers that the member has met the React icon (after its first tap), so the tip never shows again. */
export function useMarkReactionTipSeen(): () => void {
  const account = useMaybeMyProfile()?.profile.id
  return () => markTipSeen(account)
}

/**
 * The first-use explanation beside the React icon: shown once per account on this device (localStorage, as the
 * education moments are), on one card only, until "Got it" or the first React tap. Non-modal, never moves focus.
 */
export function ReactionIconTip() {
  const account = useMaybeMyProfile()?.profile.id
  const [me] = useState(() => Symbol('reaction-tip'))
  const [show, setShow] = useState(false)
  useEffect(() => {
    const update = () => {
      if (tipSeen(account)) {
        if (tipHolder === me) tipHolder = null
        setShow(false)
        return
      }
      if (tipHolder === null) tipHolder = me
      setShow(tipHolder === me)
    }
    update()
    tipListeners.add(update)
    return () => {
      tipListeners.delete(update)
      if (tipHolder === me) {
        tipHolder = null
        for (const fn of tipListeners) fn()
      }
    }
  }, [account, me])
  if (!show) return null
  return (
    <div className="mb-1 mt-1.5 flex items-start gap-2.5 rounded-2xl border border-border bg-surface-tint px-3 py-2.5" role="note" data-testid="reaction-icon-tip">
      <SplitpostReactionIcon className="mt-0.5 size-5" />
      <p className="min-w-0 flex-1 text-meta leading-snug text-text-primary">{REACTION_TIP_COPY}</p>
      <button
        type="button"
        onClick={() => markTipSeen(account)}
        className="-my-1.5 -mr-2 inline-flex size-11 shrink-0 items-center justify-center rounded-xl text-text-secondary hover:bg-ink-100/70 focus-visible:outline-[2.5px] focus-visible:outline-offset-2 focus-visible:outline-accent-edge"
        data-testid="reaction-icon-tip-dismiss"
      >
        <X className="size-4" aria-hidden="true" />
        <span className="sr-only">Got it</span>
      </button>
    </div>
  )
}

/** Test hook: lets another card hold the tip. */
export function resetReactionTipForTests() {
  tipHolder = null
}

/**
 * The identity line every reaction carries, at the top of its card: "[mark] Rosa reacted to Grace", both names linking
 * to their profiles, and a compact cobalt "Reaction" label. When the original is gone the original creator is still
 * named (the server keeps them while they are visible); when even they can't be shown, "reacted to a post".
 */
export function ReactionIdentityLine({
  post,
  reaction,
  splitBadge,
  className,
}: {
  post: Post
  reaction: PostReaction
  /** Anything that follows the label (nothing passes it today). */
  splitBadge?: ReactNode
  className?: string
}) {
  // SP-PRODUCT-005C (reaction_permanence): an account deletion or a removal names no one; otherwise as before.
  const perm = permanenceDisplay(reaction, useReactionPermanenceOn())
  const original: MemberSummary | null = perm ? originalCreatorFor(reaction, perm) : (reaction.originalCreator ?? reaction.original?.author ?? null)
  return (
    <p className={clsx('flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1 text-meta leading-snug text-sp-muted', className)} data-testid="reaction-identity">
      <SplitpostReactionIcon className="size-4" />
      <span className="min-w-0">
        <MemberLink member={post.author} /> reacted to {original ? <MemberLink member={original} /> : 'a post'}
      </span>
      <span className="rounded-full bg-nav-active-bg px-2 py-px text-caption font-bold text-nav-active-fg" data-testid="reaction-label">
        Reaction
      </span>
      {splitBadge}
    </p>
  )
}

/**
 * SP-PRODUCT-005B (reaction earnings awareness): how the eligible creator points a reaction generates are allocated,
 * for the 50/50 Split indicator and its explanation. Shown only while live_points (creator-side earning) is on; until
 * then nothing anywhere says that anyone earns from a reaction. Display only: no reward calculation lives here.
 *
 * - active: the original is live, 50% each.
 * - deleted: the original (or its creator's account) was voluntarily deleted, 100% to the reaction creator.
 * - moderated: the original was removed by moderation; the original creator's share is withheld (never shown as 50%).
 * - unknown: the original is gone and the app can't tell why. The server's reaction state says only that the original
 *   is no longer live ("removed": deleted, by its creator or by moderation) or that its creator is not visible
 *   ("unavailable": a deleted, suspended or blocked account), so no allocation is shown for the original creator.
 */
export type ReactionSplitCase = 'active' | 'deleted' | 'moderated' | 'request' | 'unknown'

/**
 * The case the card can establish from what the post carries (never guesses a voluntary deletion).
 * SP-PRODUCT-005C: with reaction_permanence on (`permanence`), the server's originalState, the same source as the live
 * engine's attribution, decides it when sent: deleted_by_creator and account_deleted 100% to the reaction creator,
 * removed_by_moderation the original creator's share withheld, removed_on_request 100% to the reaction creator (D4),
 * removal_reversed as active. Without the switch or the field, as before.
 */
export function reactionSplitCase(reaction: PostReaction, permanence = false): ReactionSplitCase {
  if (permanence && reaction.originalState) {
    switch (reaction.originalState) {
      case 'deleted_by_creator':
      case 'account_deleted':
        return 'deleted'
      case 'removed_by_moderation':
        return 'moderated'
      case 'removed_on_request':
        return 'request'
      default:
        return reaction.state === 'available' && reaction.original ? 'active' : 'unknown'
    }
  }
  return reaction.state === 'available' && reaction.original ? 'active' : 'unknown'
}

export const SPLIT_EXPLANATION = 'The original creator and the reaction creator each receive 50% of the eligible creator points generated by this reaction.'

export type ReactionSplitCopy = { chip: string; title: string; detail: string; shares: Array<{ who: string; role: 'Reaction' | 'Original'; share: string }> }

export function reactionSplitCopy(c: ReactionSplitCase, reactor: string, original: string | null): ReactionSplitCopy {
  const originalName = original ?? 'The original creator'
  switch (c) {
    case 'active':
      return {
        chip: '50/50',
        title: '50/50 Split',
        detail: SPLIT_EXPLANATION,
        shares: [
          { who: reactor, role: 'Reaction', share: '50%' },
          { who: originalName, role: 'Original', share: '50%' },
        ],
      }
    case 'deleted':
      return {
        chip: '100%',
        title: 'Split',
        detail: `The original was voluntarily deleted, so ${reactor} receives 100% of the eligible creator points generated by this reaction.`,
        shares: [{ who: reactor, role: 'Reaction', share: '100%' }],
      }
    case 'moderated':
      return {
        chip: 'Split',
        title: 'Split',
        detail: `The original was removed under Splitpost's moderation rules, so the original creator's share is withheld. ${reactor} keeps their 50% share.`,
        shares: [
          { who: reactor, role: 'Reaction', share: '50%' },
          { who: originalName, role: 'Original', share: 'Withheld' },
        ],
      }
    case 'request':
      // SP-PRODUCT-005C (D4; wording pending founder approval, D1): a privacy request is attributed like a deletion.
      return {
        chip: '100%',
        title: 'Split',
        detail: `The original was removed, so ${reactor} receives 100% of the eligible creator points generated by this reaction.`,
        shares: [{ who: reactor, role: 'Reaction', share: '100%' }],
      }
    default:
      return {
        chip: 'Split',
        title: 'Split',
        detail: `The original is no longer available, so no allocation is shown for its creator. ${reactor}'s share is unaffected.`,
        shares: [],
      }
  }
}

/**
 * The subtle Split indicator on an eligible reaction (reaction_identity and live_points both on): a two-tone dot and
 * its allocation ("50/50"), a 44px target; a tap opens the explanation (a disclosure, never a modal). Returns the chip
 * (for the reaction creator's meta line) and the explanation (a block beneath it), or null while either switch is off.
 */
export function useReactionSplit(post: Post, reaction: PostReaction | null | undefined): { chip: ReactNode; panel: ReactNode } | null {
  const live = useLivePointsOn()
  const identity = useReactionIdentityOn()
  const permanence = useReactionPermanenceOn()
  const [open, setOpen] = useState(false)
  const panelId = useId()
  if (!live || !identity || !reaction) return null
  const perm = permanenceDisplay(reaction, permanence)
  const original = perm ? originalCreatorFor(reaction, perm) : (reaction.originalCreator ?? reaction.original?.author ?? null)
  const c = reactionSplitCase(reaction, permanence)
  const copy = reactionSplitCopy(c, post.author.displayName, original?.displayName ?? null)
  const chip = (
    <button
      type="button"
      onClick={() => setOpen((o) => !o)}
      aria-expanded={open}
      aria-controls={open ? panelId : undefined}
      className="-my-3 inline-flex min-h-11 shrink-0 items-center rounded-full align-middle focus-visible:outline-[2.5px] focus-visible:outline-offset-2 focus-visible:outline-accent-edge"
      data-testid="reaction-split-badge"
      data-case={c}
    >
      <span className="inline-flex items-center gap-1 rounded-full bg-surface-card/70 px-2 py-0.5 text-caption font-semibold tabular-nums text-text-secondary ring-1 ring-border">
        <span aria-hidden="true" className="size-2 rounded-full bg-[linear-gradient(90deg,var(--color-accent-fill)_50%,var(--color-mint)_50%)]" />
        <span aria-hidden="true">{copy.chip}</span>
        <span className="sr-only">{`${copy.title}: how creator points from this reaction are shared`}</span>
      </span>
    </button>
  )
  const panel = open ? (
    <div id={panelId} role="note" className="mt-2.5 rounded-2xl bg-surface-card px-3 py-2.5 text-meta leading-snug text-text-primary shadow-sm ring-1 ring-border" data-testid="reaction-split-explanation">
      <p className="font-semibold">{copy.title}</p>
      <p className="mt-0.5 text-text-secondary" data-testid="reaction-split-detail">
        {copy.detail}
      </p>
      {copy.shares.length > 0 && (
        <ul className="mt-2 grid gap-1">
          {copy.shares.map((s) => (
            <li key={s.role} className="flex min-w-0 items-center gap-2" data-testid="reaction-split-share">
              <span aria-hidden="true" className={clsx('size-2 shrink-0 rounded-full', s.role === 'Reaction' ? 'bg-accent-fill' : 'bg-mint')} />
              <span className="min-w-0 flex-1 truncate">
                {s.who} <span className="text-text-secondary">· {s.role}</span>
              </span>
              <span className="shrink-0 font-semibold tabular-nums">{s.share}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  ) : null
  return { chip, panel }
}

export const pointsNoteLive = (originalName: string) => {
  const name = firstName(originalName)
  return `Future eligible creator points from this reaction are shared 50/50 between you and ${name}, or 100% to you if the original or ${name}'s account is voluntarily deleted.`
}

/** Whether the publish step shows the points note (both switches on): Share reaction is described by it only then. */
export function useReactionPointsNoteShown(): boolean {
  const f = useFeaturesState()
  return f?.reactionIdentity === true && f.livePoints === true
}

/**
 * Before publishing a reaction: how eligible creator points are shared, in one short line, only while the live engine
 * (live_points) is on and reaction_identity is on: 50/50 with the original creator, all of it to the reaction author
 * once the original or its creator's account is voluntarily deleted. Until then nothing is shown, so nothing suggests
 * anyone earns from a reaction.
 */
export function ReactionPointsNote({ originalName, id, className }: { originalName: string; id?: string; className?: string }) {
  const shown = useReactionPointsNoteShown()
  if (!shown) return null
  return (
    <p id={id} className={clsx('flex items-start gap-2 text-caption leading-snug text-text-secondary', className)} data-testid="reaction-points-note" data-engine="live_points">
      <span aria-hidden="true" className="mt-[3px] size-2.5 shrink-0 rounded-full bg-[linear-gradient(90deg,var(--color-accent-fill)_50%,var(--color-mint)_50%)]" />
      <span>{pointsNoteLive(originalName)}</span>
    </p>
  )
}
