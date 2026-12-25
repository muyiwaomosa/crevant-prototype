import { useState, type ReactNode } from 'react'
import clsx from 'clsx'
import { CalendarHeart, Eye, Gift, Info, MessageCircleHeart, Share2 } from 'lucide-react'
import { Sheet } from '../components/ui'
import { STAGING_SUPABASE_URL } from '../auth/config'
import { STAGING_PREVIEW_BUILD } from '../build-flags'
import { useIsOfficial } from './officialContext'
import { useDesignV3On } from './designV2'
import './profileSignature.css'

/**
 * SP-PRODUCT-006A: the Support Creator prototype (Staging only, no financial activation).
 *
 * SP-PRODUCT-007: the profile's Support button now opens the nonfinancial Support sheet on every build
 * (supportCreator.tsx). On a Staging build only, that sheet ends with a link to this prototype, which previews the
 * ways to support a creator: one-time support and monthly membership (both marked "Coming later", no prices, no
 * payment fields, no dates), support with engagement (free) and sharing the creator's profile. Nothing here reaches
 * the server: the component takes no data layer at all, and "Tell me when paid support opens" only shows a local
 * confirmation.
 *
 * The prototype exists only on a build configured for the Staging project: VITE_SUPABASE_URL equal to
 * STAGING_SUPABASE_URL, and (belt and braces) the build-time Staging flag that already gates the My Split sample
 * preview (STAGING_PREVIEW_BUILD: never true for a Vercel Production build). The Support sheet imports this module only
 * behind that compile-time flag, so a Production bundle does not contain it at all, and its marker
 * (SUPPORT_PROTOTYPE_MARKER) makes scripts/check-member-app-bundle.mjs refuse a Production bundle that does.
 */
/** The gate itself (pure, for tests): the Staging project's URL on a Staging build. */
export function supportPrototypeGate(url: unknown, stagingBuild: boolean): boolean {
  if (!stagingBuild || typeof url !== 'string') return false
  return url.trim().replace(/\/+$/, '') === STAGING_SUPABASE_URL
}

/** True only on a Staging build whose Supabase project is Staging. */
export function isSupportPrototypeEnabled(): boolean {
  // The compile-time Staging flag first, read here directly so the bundler sees the literal: in every Production build
  // it is false, the gate is dead code and the Staging project's address is not in the bundle (a member Production
  // bundle must never contain it: scripts/check-member-app-bundle.mjs refuses the deploy otherwise).
  if (typeof __CREVANT_STAGING_PREVIEW__ === 'undefined' || !__CREVANT_STAGING_PREVIEW__) return false
  return supportPrototypeGate(import.meta.env.VITE_SUPABASE_URL, STAGING_PREVIEW_BUILD)
}

export const SUPPORT_PREVIEW_NOTE = 'Preview only. Paid support is not available yet. Nothing is charged and no payment details are collected.'

/** In the prototype's code only: a member Production bundle that contains it is refused (scripts/staging-preview.mjs). */
export const SUPPORT_PROTOTYPE_MARKER = 'splitpost-staging-support-prototype'

export type SupportPrototypeEntryProps = {
  creator: { id: string; displayName: string }
  /** Shares the creator's profile (the profile's own Share). */
  onShare: () => void | Promise<void>
  /** Brings the creator's posts into view (closing the sheets first). */
  onEngage?: () => void
}

/**
 * SP-PRODUCT-007: the prototype's way in, at the foot of the nonfinancial Support sheet (supportCreator.tsx), which the
 * profile's Support button opens on every build. Loaded on demand only by a Staging build; renders nothing on any other
 * build, and never for the official account.
 */
export function SupportPrototypeEntry({ creator, onShare, onEngage }: SupportPrototypeEntryProps) {
  const official = useIsOfficial(creator.id)
  const [open, setOpen] = useState(false)
  if (official || !isSupportPrototypeEnabled()) return null
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        className="flex min-h-12 w-full items-center gap-3 rounded-2xl border border-dashed px-4 py-2.5 text-left sig-line sig-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--sig-accent)]"
        data-testid="support-prototype-button"
        data-preview={SUPPORT_PROTOTYPE_MARKER}
      >
        <Info className="size-5 shrink-0" aria-hidden="true" />
        <span className="grid min-w-0 flex-1 gap-0.5">
          <span className="text-body font-semibold">Staging preview: paid support ideas</span>
          <span className="text-meta leading-snug sig-muted">Staging only. Never shown to members in Production.</span>
        </span>
      </button>
      <SupportPrototypeSheet
        open={open}
        creator={creator}
        onClose={() => setOpen(false)}
        onShare={onShare}
        onEngage={
          onEngage
            ? () => {
                setOpen(false)
                onEngage()
              }
            : undefined
        }
      />
    </>
  )
}

/**
 * Premium redesign (design_v3, founder, Dec 24: "an option to support the creator financially"): on a Staging build
 * the Support sheet leads with the prototype's financial ideas, one-time support and monthly membership, both "Coming
 * later", before the free ways to support. Loaded on demand from this module's own chunk, exactly as the entry is, and
 * behind the same gate; words only (no prices, payment fields, dates or buttons) and nothing reaches the server.
 */
export function SupportPrototypeLead({ creator }: Pick<SupportPrototypeEntryProps, 'creator'>) {
  const official = useIsOfficial(creator.id)
  // v8 (design_v3 is on wherever this lead shows): the saffron Preview tag over the ideas, so they read as a preview.
  const v8 = useDesignV3On()
  if (official || !isSupportPrototypeEnabled()) return null
  const first = creator.displayName.split(/\s+/)[0] || creator.displayName
  return (
    <section className="grid gap-2" aria-labelledby="support-prototype-lead-title" data-testid="support-prototype-lead" data-preview={SUPPORT_PROTOTYPE_MARKER}>
      {v8 && (
        <span className="v8s-prevtag" data-testid="support-preview-tag">
          <Eye aria-hidden="true" strokeWidth={2.4} />
          Preview
        </span>
      )}
      <h3 id="support-prototype-lead-title" className="text-body font-bold sig-ink">
        Support {first} directly
      </h3>
      <ul className="grid gap-2" aria-label={`Ways to support ${first} directly`}>
        <Option icon={<Gift />} title="One-time support" body={`Send ${first} a one-off thank you.`} tag="Coming later" testId="support-option-one-time" />
        <Option icon={<CalendarHeart />} title="Monthly membership" body={`Support ${first} every month.`} tag="Coming later" testId="support-option-membership" />
      </ul>
      <p className="flex items-start gap-2 rounded-2xl px-4 py-3 text-meta leading-snug sig-soft sig-ink" data-testid="support-prototype-note">
        <Info className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
        <span>{SUPPORT_PREVIEW_NOTE}</span>
      </p>
    </section>
  )
}

export function SupportPrototypeSheet({
  open,
  creator,
  onClose,
  onShare,
  onEngage,
}: {
  open: boolean
  creator: { id: string; displayName: string }
  onClose: () => void
  onShare: () => void | Promise<void>
  onEngage?: () => void
}) {
  const first = creator.displayName.split(/\s+/)[0] || creator.displayName
  // Local only: nothing is recorded anywhere, and it is gone when the sheet closes.
  const [asked, setAsked] = useState(false)
  const close = () => {
    setAsked(false)
    onClose()
  }
  return (
    <Sheet open={open} onClose={close} title={`Support ${first}`} description="A preview of ways to support creators on Splitpost." testId="support-prototype-sheet">
      <div className="sig-tokens grid gap-3" data-preview={SUPPORT_PROTOTYPE_MARKER}>
        <p className="flex items-start gap-2 rounded-2xl px-4 py-3 text-meta leading-snug sig-soft sig-ink" data-testid="support-prototype-note">
          <Info className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span>{SUPPORT_PREVIEW_NOTE}</span>
        </p>
        <ul className="grid gap-2" aria-label="Ways to support">
          <Option icon={<Gift />} title="One-time support" body={`Send ${first} a one-off thank you.`} tag="Coming later" testId="support-option-one-time" />
          <Option icon={<CalendarHeart />} title="Monthly membership" body={`Support ${first} every month.`} tag="Coming later" testId="support-option-membership" />
          <Option
            icon={<MessageCircleHeart />}
            title="Support with engagement"
            body={`React to, comment on and share ${first}'s posts.`}
            tag="Free"
            free
            testId="support-option-engagement"
            action={
              onEngage ? (
                <button type="button" onClick={onEngage} className="sig-btn sig-btn-quiet mt-2 w-fit text-meta" data-testid="support-engage">
                  See {first}'s posts
                </button>
              ) : null
            }
          />
          <Option
            icon={<Share2 />}
            title={`Share ${first}'s profile`}
            body="Help more people find their work."
            tag="Free"
            free
            testId="support-option-share"
            action={
              <button type="button" onClick={() => void onShare()} className="sig-btn sig-btn-quiet mt-2 w-fit text-meta" data-testid="support-share">
                <Share2 className="size-4" aria-hidden="true" /> Share profile
              </button>
            }
          />
        </ul>
        <div aria-live="polite">
          {asked && (
            <p className="rounded-2xl px-4 py-3 text-meta leading-snug sig-soft sig-ink" data-testid="support-prototype-confirmation">
              Thanks for your interest. This is a preview, so nothing was recorded or sent and no reminder has been set.
            </p>
          )}
        </div>
        <div className="grid gap-2">
          {!asked && (
            <button type="button" onClick={() => setAsked(true)} className="sig-btn sig-btn-primary w-full" data-testid="support-prototype-notify">
              Tell me when paid support opens
            </button>
          )}
          <button type="button" onClick={close} className="sig-btn sig-btn-quiet w-full">
            {asked ? 'Done' : 'Not now'}
          </button>
        </div>
      </div>
    </Sheet>
  )
}

function Option({
  icon,
  title,
  body,
  tag,
  free = false,
  action,
  testId,
}: {
  icon: ReactNode
  title: string
  body: string
  tag: string
  free?: boolean
  action?: ReactNode
  testId: string
}) {
  return (
    <li className="flex items-start gap-3 rounded-2xl border px-4 py-3 sig-line" data-testid={testId} data-available={free ? 'free' : 'later'}>
      <span className={clsx('grid size-10 shrink-0 place-items-center rounded-full [&_svg]:size-5', free ? 'sig-btn-mint' : 'sig-soft sig-ink')} aria-hidden="true">
        {icon}
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <h3 className="text-body font-bold sig-ink">{title}</h3>
          <span
            className={clsx('rounded-full px-2 py-0.5 text-caption font-bold', free ? 'sig-btn-mint' : 'sig-soft sig-muted')}
            data-testid="support-option-tag"
          >
            {tag}
          </span>
        </div>
        <p className="mt-0.5 text-meta leading-snug sig-muted">{body}</p>
        {action}
      </div>
    </li>
  )
}
