import { lazy, Suspense, useState, type ComponentType, type LazyExoticComponent, type ReactNode } from 'react'
import clsx from 'clsx'
import { ChevronRight, Grid2x2, Heart, Share2 } from 'lucide-react'
import { Sheet } from '../components/ui'
import { RelationshipButtons } from './components'
import { useIsOfficial } from './officialContext'
import { useDesignV3On } from './designV2'
import { SplitpostReactionIcon } from './reactionIcon'
import type { SupportPrototypeEntryProps } from './supportPrototype'
import './profileSignature.css'
import { V8SupportHead } from './v8/supportV8'

/**
 * SP-PRODUCT-007 (Porcelain, 007E): Support Creator, for every build, Production included.
 *
 * On someone else's profile the Support button opens a sheet of things a member can do for a creator today, all free
 * and all real: Follow and Add to Clique (the profile's own follow and Clique logic, with its limits and eligibility:
 * the Clique only takes creators you follow, a full Clique offers a replacement), Share their profile, and See their
 * posts or reactions. No prices, no payment, no promise of paid support and no intent is recorded: the sheet writes
 * nothing beyond the follow and Clique changes the member chooses.
 *
 * On a Staging build only, the sheet also links to the Staging-only paid support prototype (supportPrototype.tsx),
 * loaded on demand from its own chunk. Its import sits behind the compile-time Staging flag, so a Production build has
 * neither the link nor the prototype (scripts/check-member-app-bundle.mjs refuses a Production bundle that contains
 * the prototype's marker).
 */

/** The creator this sheet is about: what the follow and Clique buttons need. */
export type SupportCreator = { id: string; username: string; displayName: string; followedByMe: boolean; inMyClique: boolean }

let prototypeEntry: LazyExoticComponent<ComponentType<SupportPrototypeEntryProps>> | null = null
/** The Staging-only prototype's entry, or null in every other build (the branch, and so the chunk, is compiled out). */
function stagingPrototypeEntry() {
  if (typeof __CREVANT_STAGING_PREVIEW__ === 'undefined' || !__CREVANT_STAGING_PREVIEW__) return null
  prototypeEntry ??= lazy(() => import('./supportPrototype').then((m) => ({ default: m.SupportPrototypeEntry })))
  return prototypeEntry
}

let prototypeLead: LazyExoticComponent<ComponentType<Pick<SupportPrototypeEntryProps, 'creator'>>> | null = null
/** design_v3: the prototype's financial ideas at the top of the sheet; the same chunk, the same compile-time branch. */
function stagingPrototypeLead() {
  if (typeof __CREVANT_STAGING_PREVIEW__ === 'undefined' || !__CREVANT_STAGING_PREVIEW__) return null
  prototypeLead ??= lazy(() => import('./supportPrototype').then((m) => ({ default: m.SupportPrototypeLead })))
  return prototypeLead
}

/** The Support button (the profile's third action) and its sheet; never for the official account. */
export function SupportCreatorButton({
  creator,
  onChange,
  onShare,
  onSeePosts,
  onSeeReactions,
  className,
}: {
  creator: SupportCreator
  /** After a follow or Clique change: the profile refreshes. */
  onChange: () => void | Promise<void>
  /** Shares the creator's profile (the profile's own Share). */
  onShare: () => void | Promise<void>
  /** Shows their Posts tab and brings it into view. */
  onSeePosts: () => void
  /** Shows their Reactions tab, where the profile has one. */
  onSeeReactions?: () => void
  className?: string
}) {
  const official = useIsOfficial(creator.id)
  const [open, setOpen] = useState(false)
  if (official) return null
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} aria-haspopup="dialog" className={clsx('sig-btn sig-btn-quiet', className)} data-testid="support-creator-button">
        <Heart className="size-[18px] shrink-0" strokeWidth={2} aria-hidden="true" />
        Support<span className="sr-only">{` ${creator.displayName}`}</span>
      </button>
      <SupportCreatorSheet
        open={open}
        creator={creator}
        onClose={() => setOpen(false)}
        onChange={onChange}
        onShare={onShare}
        onSeePosts={() => {
          setOpen(false)
          onSeePosts()
        }}
        onSeeReactions={
          onSeeReactions
            ? () => {
                setOpen(false)
                onSeeReactions()
              }
            : undefined
        }
      />
    </>
  )
}

export function SupportCreatorSheet({
  open,
  creator,
  onClose,
  onChange,
  onShare,
  onSeePosts,
  onSeeReactions,
}: {
  open: boolean
  creator: SupportCreator
  onClose: () => void
  onChange: () => void | Promise<void>
  onShare: () => void | Promise<void>
  onSeePosts: () => void
  onSeeReactions?: () => void
}) {
  const first = creator.displayName.split(/\s+/)[0] || creator.displayName
  // design_v3 (founder, Dec 24): on a Staging build the sheet leads with the prototype's financial ideas, then the free
  // ways to support; the prototype's link at the foot gives way to it. Off: exactly as before.
  const v3 = useDesignV3On()
  const Lead = v3 ? stagingPrototypeLead() : null
  const Prototype = Lead ? null : stagingPrototypeEntry()
  return (
    <Sheet open={open} onClose={onClose} title={`Support ${first}`} description={Lead ? `Ways to support ${first} on Splitpost.` : `Free ways to help ${first} grow on Splitpost.`} testId="support-creator-sheet">
      <div className="sig-tokens grid gap-4" data-design={v3 ? 'v3' : undefined}>
        {/* v8 (design_v3): who the sheet is about, the portrait and @handle under the title. */}
        {v3 && <V8SupportHead creator={creator} />}
        {Lead && (
          <Suspense fallback={null}>
            <Lead creator={creator} />
          </Suspense>
        )}
        <section className="grid gap-2" aria-labelledby="support-connect" data-testid="support-connect">
          <h3 id="support-connect" className="text-body font-bold sig-ink">
            {creator.followedByMe ? (creator.inMyClique ? `${first} is in your Clique` : `Add ${first} to your Clique`) : `Follow ${first}`}
          </h3>
          <p className="text-meta leading-snug sig-muted">
            {creator.followedByMe
              ? creator.inMyClique
                ? 'Your Clique is the few creators you keep closest.'
                : 'Keep them close: your Clique is the few creators you follow most closely.'
              : 'Their new posts appear on your Home. Once you follow them you can add them to your Clique.'}
          </p>
          <RelationshipButtons member={creator} onChange={() => onChange()} size="md" source="profile" cliqueTone="seafoam" />
        </section>
        <ul className="grid gap-2" aria-label={`More ways to support ${first}`}>
          <Action icon={<Share2 />} label={`Share ${first}'s profile`} body="Help more people find their work." onClick={() => void onShare()} testId="support-share" />
          <Action icon={<Grid2x2 />} label={`See ${first}'s posts`} body="Like, comment on and repost what they share." onClick={onSeePosts} testId="support-see-posts" />
          {onSeeReactions && (
            <Action icon={<SplitpostReactionIcon className="size-5" />} label={`See ${first}'s reactions`} body="Their takes on other creators' posts." onClick={onSeeReactions} testId="support-see-reactions" />
          )}
        </ul>
        {Prototype && (
          <Suspense fallback={null}>
            <Prototype creator={creator} onShare={onShare} onEngage={onSeePosts} />
          </Suspense>
        )}
      </div>
    </Sheet>
  )
}

function Action({ icon, label, body, onClick, testId }: { icon: ReactNode; label: string; body: string; onClick: () => void; testId: string }) {
  return (
    <li>
      <button
        type="button"
        onClick={onClick}
        className="flex min-h-14 w-full items-center gap-3 rounded-2xl border px-4 py-3 text-left sig-line hover:bg-[var(--sig-soft)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--sig-accent)]"
        data-testid={testId}
      >
        <span className="grid size-10 shrink-0 place-items-center rounded-full sig-soft sig-ink [&_svg]:size-5" aria-hidden="true">
          {icon}
        </span>
        <span className="grid min-w-0 flex-1 gap-0.5">
          <span className="text-body font-bold sig-ink">{label}</span>
          <span className="text-meta leading-snug sig-muted">{body}</span>
        </span>
        <ChevronRight className="size-5 shrink-0 sig-muted" aria-hidden="true" />
      </button>
    </li>
  )
}
