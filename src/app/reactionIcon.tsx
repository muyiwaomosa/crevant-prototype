import clsx from 'clsx'
import { useEffect, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { X } from 'lucide-react'
import type { MemberSummary, Post, PostMedia, PostReaction } from './api'
import { useMaybeMyProfile } from './AppApiContext'
import { useFeaturesState } from './onboarding'
import { MemberLink } from './components'
import { firstName, originalNoun, reactionWays, useOpenReaction } from './reactionChooser'
import { takePath } from './reactions'
import { useVideoStatus } from './video'

/**
 * SP-PRODUCT-005B (reaction_identity, founder brief Dec 18): the Splitpost reaction mark and the identity a reaction
 * carries. With the switch on, the card's "React to this" pill becomes this icon in the action row, every reaction
 * says who reacted to whom, and a reaction's profile tile carries the mark. Off (or before the switch is known), none
 * of this renders and the app is exactly as before.
 *
 * SP-PRODUCT-005B2 (same switch): a reaction is recognisable without opening it. The colours say who is who everywhere
 * a reaction shows: seafoam is the original and its creator, cobalt is the reaction and its author (the two frames of
 * the mark). The identity line heads the card, the original sits in the signature frame (a fine seafoam-to-cobalt
 * edge), and the players label both pictures in those colours.
 *
 * Points: the 50/50 split badge and the split explanation at publishing follow the ACTIVE engine. Only while live_points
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
 * The Splitpost reaction mark: two overlapping rounded media frames, the reaction (cobalt, with a play mark) in front
 * of the original (seafoam). Drawn from the design tokens (accent-fill is the official cobalt in light and the lifted
 * cobalt in dark; accent-2 is seafoam in both), so it reads in either mode. Decorative: the control names itself.
 */
export function SplitpostReactionIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={clsx('shrink-0', className)} aria-hidden="true" focusable="false" data-testid="splitpost-reaction-icon">
      {/* The original, behind. */}
      <rect x="2.5" y="2.5" width="12.5" height="15" rx="3.25" className="fill-accent-2" />
      {/* The reaction, in front, cut from the original by a thin gap in the surface colour. */}
      <rect x="8.25" y="6.75" width="13.25" height="15" rx="3.25" className="fill-accent-fill stroke-surface-card" strokeWidth="1.75" />
      <path d="M13.4 11.35v5.3c0 .5.55.8.97.53l4.1-2.65a.63.63 0 0 0 0-1.06l-4.1-2.65a.63.63 0 0 0-.97.53Z" className="fill-on-accent" />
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
  /** The 50/50 split badge (ReactionSplitBadge), only while live_points is on. */
  splitBadge?: ReactNode
  className?: string
}) {
  const original: MemberSummary | null = reaction.originalCreator ?? reaction.original?.author ?? null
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
 * The subtle 50/50 Split indicator (live_points only): a two-tone dot (seafoam original, cobalt reaction) and "50/50",
 * named in full for screen readers. Only while the original is live: once it is gone the split no longer applies
 * (a voluntary deletion sends the creator share to the reaction author).
 */
export function ReactionSplitBadge({ reactor, original }: { reactor: string; original: string }) {
  const full = `Split 50/50: eligible creator points from this reaction are shared between ${reactor} and ${original}`
  return (
    <span
      className="inline-flex items-center gap-1 rounded-full border border-border px-1.5 py-px text-caption font-semibold tabular-nums text-text-secondary"
      title={full}
      data-testid="reaction-split-badge"
    >
      <span aria-hidden="true" className="size-2 rounded-full bg-[linear-gradient(90deg,var(--color-accent-2)_50%,var(--color-accent-fill)_50%)]" />
      <span aria-hidden="true">50/50</span>
      <span className="sr-only">{full}</span>
    </span>
  )
}

/** The identity line with the split badge where it applies (live_points on and the original live). */
export function ReactionHeaderLine({ post, reaction, className }: { post: Post; reaction: PostReaction; className?: string }) {
  const live = useLivePointsOn()
  const original = reaction.originalCreator ?? reaction.original?.author ?? null
  const badge = live && reaction.state === 'available' && original ? <ReactionSplitBadge reactor={post.author.displayName} original={original.displayName} /> : undefined
  return <ReactionIdentityLine post={post} reaction={reaction} splitBadge={badge} className={className} />
}

/**
 * The signature frame a reaction's original (or its synced player) sits in: a fine seafoam-to-cobalt edge, the two
 * colours of the mark, the same for video, written, photo and sequenced reactions.
 */
export function ReactionSignatureFrame({ children }: { children: ReactNode }) {
  return (
    <div
      className="rounded-[calc(var(--radius-media)+2px)] bg-[linear-gradient(135deg,var(--color-accent-2),var(--color-accent-fill))] p-[2px]"
      data-testid="reaction-signature-frame"
    >
      <div className="grid gap-1 rounded-media bg-surface-card p-1.5">{children}</div>
    </div>
  )
}

export const POINTS_NOTE_PILOT = "During the pilot, reactions don't earn creator points. Viewers earn Connection Points for qualified views of their Clique creators' new posts."
export const pointsNoteLive = (originalName: string) => {
  const name = firstName(originalName)
  return `Future eligible creator points from this reaction are shared 50/50 between you and ${name}, or 100% to you if the original or ${name}'s account is voluntarily deleted.`
}

/**
 * Before publishing a reaction: how eligible creator points are shared, in one or two short lines, as the ACTIVE engine
 * has it. live_points on: 50/50 with the original creator (all of it to the reaction author once the original or its
 * creator's account is voluntarily deleted). Off (today): reactions earn no creator points; viewers earn for qualified
 * views of their Clique creators' new posts. Only with reaction_identity on.
 */
export function ReactionPointsNote({ originalName, id, className }: { originalName: string; id?: string; className?: string }) {
  const f = useFeaturesState()
  if (f?.reactionIdentity !== true) return null
  const live = f.livePoints === true
  return (
    <p id={id} className={clsx('flex items-start gap-2 text-caption leading-snug text-text-secondary', className)} data-testid="reaction-points-note" data-engine={live ? 'live_points' : 'pilot'}>
      {live ? (
        <span aria-hidden="true" className="mt-[3px] size-2.5 shrink-0 rounded-full bg-[linear-gradient(90deg,var(--color-accent-2)_50%,var(--color-accent-fill)_50%)]" />
      ) : (
        <SplitpostReactionIcon className="mt-px size-4" />
      )}
      <span>{live ? pointsNoteLive(originalName) : POINTS_NOTE_PILOT}</span>
    </p>
  )
}
