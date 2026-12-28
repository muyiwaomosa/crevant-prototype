import clsx from 'clsx'
import { useEffect, useId, useState } from 'react'
import { useToast } from '../components/ui'
import { messageFor, type FormerOriginal, type MemberSummary, type Post, type PostMedia, type PostReaction, type ReactionOriginal, type ReactionPersistence } from './api'
import { useAppApi } from './AppApiContext'
import { useFeaturesState } from './onboarding'
import { When } from './components'
import { PostPhoto } from './media'
import { PostVideo } from './video'

/**
 * SP-PRODUCT-005C (reaction_permanence; docs/sp-product-005/PERMANENCE-DESIGN.md): the member screens for reaction
 * permanence. Everything here is behind the switch: off (or while loading, or before the migration), every function
 * returns null and every screen is exactly as before. With it on, the screens read only what the server sends
 * (PostReaction.originalState, permanent, formerOriginal, ReactionOriginal.retained, PostReactionInfo.permanenceOffered);
 * when those fields are absent (member Production), the screens again fall back to today's behaviour.
 *
 * Nothing here mentions points, a split or earnings: the 50/50 explanation stays in reactionIcon.tsx and shows only
 * while live_points is on.
 */

/** The switch as the app reads it (off while loading and before the migration). */
export function useReactionPermanenceOn(): boolean {
  return useFeaturesState()?.reactionPermanence === true
}

/**
 * The notice version the server records with the creator's setting and the author's acceptance (20270129580000,
 * app_reaction_persistence notice_version). The copy below is the text of that version: if the server reports a
 * different version, this client's copy is out of date and the setting cannot be turned on from it.
 */
export const PERMANENCE_NOTICE_VERSION = 'permanence-draft-1'

/**
 * Member-facing copy, from PERMANENCE-DESIGN.md section 6 ("Proposed copy").
 * PENDING FOUNDER APPROVAL (decision D1): not to be shown to members until approved and the revised Terms and Privacy
 * Notice are published. Every string a member can read on these screens is here.
 */
export const PERMANENCE_COPY = {
  // D1 pending: Settings, Reactions.
  settingLabel: 'Keep reactions if you delete a post',
  settingDetail:
    "When this is on, reactions published from now on keep showing your post (its caption as it was when they reacted, and its photo or video) even if you later delete the post or your account. If you delete your account, your name is removed from it. Posts removed for privacy, copyright, safety or moderation reasons are removed from reactions too. Reactions published while this is off aren't affected.",
  // D1 pending: the reaction author, at publication (only when offered).
  offer: (name: string) =>
    `${name} lets reactions keep their post. Your reaction will keep showing it as it is now, even if ${name} deletes it later. It can still be removed for privacy, copyright, safety or moderation reasons.`,
  keep: 'Publish and keep the original',
  dontKeep: 'Publish without keeping it',
  // D1 pending: the card.
  deleted: (name: string) => `${name} deleted this post. It stays here because they allowed reactions to keep it.`,
  formerMember: 'Original by a former member.',
  removed: 'The original post was removed.',
} as const

/** What a reaction card shows of an original that is no longer live (null: as today). */
export type PermanenceDisplay =
  | { kind: 'kept'; original: ReactionOriginal; note: string }
  | { kind: 'former'; former: FormerOriginal; note: string }
  | { kind: 'removed'; reason: 'removed_by_moderation' | 'removed_on_request'; note: string }

/**
 * The card's state from the server's original_state (switch on only):
 * - active, removal_reversed, or no state sent: null (the card as today);
 * - deleted_by_creator with the kept original: the original as it was, credited to its creator, with the note;
 * - account_deleted with the authorless snapshot: the snapshot, never the deleted member's name, avatar or link;
 * - removed_by_moderation, removed_on_request: a neutral "removed" state, nothing of the original;
 * - deleted_by_creator or account_deleted without anything kept (not a permanent reaction): null (as today).
 */
export function permanenceDisplay(reaction: PostReaction | null | undefined, on: boolean): PermanenceDisplay | null {
  if (!on || !reaction || !reaction.originalState) return null
  switch (reaction.originalState) {
    case 'deleted_by_creator':
      return reaction.original ? { kind: 'kept', original: reaction.original, note: PERMANENCE_COPY.deleted(reaction.original.author.displayName) } : null
    case 'account_deleted':
      return reaction.formerOriginal ? { kind: 'former', former: reaction.formerOriginal, note: PERMANENCE_COPY.formerMember } : null
    case 'removed_by_moderation':
    case 'removed_on_request':
      return { kind: 'removed', reason: reaction.originalState, note: PERMANENCE_COPY.removed }
    default:
      return null
  }
}

/** The card's state, read with the switch. */
export function usePermanenceDisplay(reaction: PostReaction | null | undefined): PermanenceDisplay | null {
  return permanenceDisplay(reaction, useReactionPermanenceOn())
}

/**
 * Who the card names as the original's creator. Today's rule (the server's original creator, else the original's
 * author) unless the permanence state says otherwise: an account deletion or a removal names no one.
 */
export function originalCreatorFor(reaction: PostReaction, display: PermanenceDisplay | null): MemberSummary | null {
  if (display && display.kind !== 'kept') return null
  return reaction.originalCreator ?? reaction.original?.author ?? null
}

/** The note under or in place of the original: a polite status line, with design_v2 tokens (light and dark). */
export function PermanenceNote({ display, className }: { display: PermanenceDisplay; className?: string }) {
  return (
    <p
      className={clsx(
        'rounded-xl bg-surface-card/70 px-3.5 py-3 text-meta leading-snug text-text-secondary ring-1 ring-border',
        className,
      )}
      data-testid={display.kind === 'removed' ? 'reaction-original-gone' : 'reaction-permanence-note'}
      data-permanence={display.kind}
      data-reason={display.kind === 'removed' ? display.reason : undefined}
    >
      {display.note}
    </p>
  )
}

/**
 * The kept photo or video, shown in place (the original's own page no longer exists, so nothing links to it). Played
 * through the existing post-media links for the original's id; a kept video never counts towards a completion.
 */
export function KeptMedia({ id, media, creditName }: { id: string; media: PostMedia | null; creditName: string }) {
  if (!media || (media.kind !== 'photo' && media.kind !== 'video')) return null
  const post = { id, media, body: '', author: { id: '', username: '', displayName: creditName } } as unknown as Post
  return (
    <div className="mt-3 overflow-hidden rounded-media bg-surface-media" data-testid="reaction-kept-media" data-kind={media.kind}>
      {media.kind === 'photo' ? <PostPhoto post={post} bleed /> : <PostVideo post={post} bleed counted={false} />}
    </div>
  )
}

/** The kept caption, unlinked, clamped as cards show it. */
export function KeptCaption({ body, className }: { body: string; className?: string }) {
  if (body === '') return null
  return (
    <p className={clsx('mt-2.5 line-clamp-4 whitespace-pre-wrap break-words text-subhead leading-snug text-pretty text-text-primary', className)} data-testid="reaction-kept-caption">
      <span className="sr-only">Original post: </span>
      {body}
    </p>
  )
}

/**
 * With reaction_identity off: the kept original (deleted by its creator) or the authorless snapshot (account deleted),
 * in the classic card's place, unlinked, with the note; or the neutral removed line.
 */
export function PermanenceOriginalBlock({ display }: { display: PermanenceDisplay }) {
  if (display.kind === 'removed') return <PermanenceNote display={display} />
  const kept = display.kind === 'kept'
  const body = kept ? display.original.body : display.former.body
  const media = kept ? display.original.media : display.former.media
  const id = kept ? display.original.id : display.former.id
  const createdAt = kept ? display.original.createdAt : display.former.createdAt
  return (
    <section
      className="rounded-media border border-card-edge bg-surface-card px-3.5 py-3"
      aria-label={kept ? `Original by ${display.original.author.displayName}` : 'Original by a former member'}
      data-testid="reaction-kept-original"
      data-permanence={display.kind}
    >
      <p className="truncate text-meta text-text-secondary">
        {kept ? <span className="font-semibold text-text-primary">{display.original.author.displayName}</span> : <span className="font-semibold text-text-primary">Original post</span>}
        {createdAt && (
          <>
            {' · '}
            <When iso={createdAt} />
          </>
        )}
      </p>
      <KeptCaption body={body} className="mt-1 text-body" />
      <KeptMedia id={id} media={media} creditName={kept ? display.original.author.displayName : 'a former member'} />
      <PermanenceNote display={display} className="mt-3" />
    </section>
  )
}

// ---------------------------------------------------------------------------------------------------------------------
// The creator's setting: "Keep reactions if you delete a post" (Settings, privacy, beneath "Reactions to your posts").

/**
 * Shown only while the switch is on and the server has the setting (app_reaction_persistence; null before the
 * migration, so member Production shows nothing). Off by default, opt-in. Turning it off is always possible; turning
 * it on needs the server to allow it now (available) and the notice this copy belongs to (PERMANENCE_NOTICE_VERSION).
 */
export function PermanenceSettingPanel() {
  const api = useAppApi()
  const on = useReactionPermanenceOn()
  const toast = useToast()
  const id = useId()
  const [value, setValue] = useState<ReactionPersistence | null | undefined>(undefined)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  useEffect(() => {
    if (!on || !api.reactionPersistence) return
    let live = true
    api.reactionPersistence().then(
      (v) => live && setValue(v),
      (e) => live && setError(e),
    )
    return () => {
      live = false
    }
  }, [api, on])
  if (!on || !api.reactionPersistence || !api.setReactionPersistence || value === null) return null
  if (value === undefined && error === null) return null
  const currentCopy = value?.noticeVersion === PERMANENCE_NOTICE_VERSION
  const canTurnOn = value?.available === true && currentCopy
  const checked = value?.keep === true
  // A member who has it on can always turn it off; otherwise there is nothing to offer.
  if (value && !checked && !canTurnOn) return null
  async function toggle(next: boolean) {
    if (!value || busy) return
    const before = value
    setValue({ ...value, keep: next })
    setBusy(true)
    setError(null)
    try {
      await api.setReactionPersistence!(next)
      toast({ tone: 'success', title: 'Saved' })
    } catch (e) {
      setValue(before)
      setError(e)
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="mb-6 grid gap-2" aria-labelledby={`${id}-title`} data-testid="permanence-setting" data-notice-version={value?.noticeVersion}>
      <h2 id={`${id}-title`} className="font-display text-subhead font-extrabold text-text-primary">
        Keep reactions
      </h2>
      <label className="flex min-h-11 cursor-pointer items-start gap-3 rounded-2xl border border-border bg-surface-card px-4 py-3" data-testid="permanence-setting-row">
        <input
          type="checkbox"
          role="switch"
          checked={checked}
          aria-checked={checked}
          aria-labelledby={`${id}-label`}
          aria-describedby={`${id}-detail`}
          disabled={!value || busy || (!checked && !canTurnOn)}
          onChange={(e) => void toggle(e.currentTarget.checked)}
          className="mt-0.5 size-5 shrink-0 accent-accent"
          data-testid="permanence-setting-toggle"
        />
        <span className="grid min-w-0 gap-1">
          <span id={`${id}-label`} className="text-body font-semibold text-text-primary">
            {PERMANENCE_COPY.settingLabel}
          </span>
          <span id={`${id}-detail`} className="text-meta leading-snug text-text-secondary">
            {PERMANENCE_COPY.settingDetail}
          </span>
        </span>
      </label>
      {error !== null && (
        <p className="text-meta text-danger" role="alert" data-testid="permanence-setting-error">
          {messageFor(error)}
        </p>
      )}
    </section>
  )
}

// ---------------------------------------------------------------------------------------------------------------------
// The reaction author's acceptance, at publication (only when offered).

/**
 * Whether the publish step offers permanence: the switch is on, the server said a take published now may be permanent
 * (permanenceOffered, sent only while the switch is on), and the acceptance call exists.
 */
export function usePermanenceOffered(offered: boolean | undefined): boolean {
  const on = useReactionPermanenceOn()
  const api = useAppApi()
  return on && offered === true && typeof api.acceptReactionPermanence === 'function'
}

/** The notice above the two publish buttons. */
export function PermanenceOfferNotice({ name, id, className }: { name: string; id: string; className?: string }) {
  return (
    <p id={id} className={clsx('rounded-2xl bg-surface-inset px-3.5 py-3 text-meta leading-snug text-text-primary', className)} data-testid="permanence-offer" data-notice-version={PERMANENCE_NOTICE_VERSION}>
      {PERMANENCE_COPY.offer(name)}
    </p>
  )
}
