import clsx from 'clsx'
import { useEffect, useId, useState, type ReactNode } from 'react'
import { Check, Star } from 'lucide-react'
import type { MemberPreferencesApi } from './api/memberPreferences'
import type { TaxonomyNode } from './api/taxonomy'
import { useAppApi } from './AppApiContext'
import { EVERYDAY_GROUP, MAX_PRIORITIES, type MattersGroup } from './preferencesModel'

/**
 * The pickers of the 08-UX-PREVIEWS revision 3 preferences (SP-MVP-EXT-001),
 * used by Settings › Make Splitpost yours and What you share (makeYours.tsx).
 * SP-ACT-001 R1.10 (progressive onboarding) took the 08 questions out of first
 * run: the introduction, what matters with its consents, right now and what
 * you share are asked in context (progressive.tsx) and kept in Settings. First
 * run is the name and one optional interests screen (profileDetails.tsx).
 */

/** The taxonomy for the preference screens: undefined while loading, null when it can't be read. */
export function usePreferenceTaxonomy(enabled: boolean) {
  const api = useAppApi()
  const [nodes, setNodes] = useState<TaxonomyNode[] | null | undefined>(undefined)
  useEffect(() => {
    // Read from the api inside the effect: a data layer may hand out a new object on every read.
    const prefs: MemberPreferencesApi | undefined = enabled ? api.memberPreferences : undefined
    if (!prefs) return setNodes(null)
    let live = true
    prefs.taxonomy().then(
      (t) => live && setNodes(t && t.available ? t.nodes : null),
      () => live && setNodes(null),
    )
    return () => {
      live = false
    }
  }, [api, enabled])
  return nodes
}

/** A choice chip (aria-pressed), as the interest picker draws them. */
export function PickChip({
  on,
  onClick,
  children,
  disabled,
  icon,
}: {
  on: boolean
  onClick: () => void
  children: ReactNode
  disabled?: boolean
  icon?: ReactNode
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      aria-disabled={disabled || undefined}
      onClick={() => !disabled && onClick()}
      className={clsx(
        'inline-flex min-h-11 max-w-full items-center gap-1.5 rounded-full border px-4 text-left text-sm font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-300',
        on ? 'border-brand-700 bg-brand-700 text-white' : 'border-ink-200 bg-white text-ink-800 hover:border-ink-300',
        disabled && 'cursor-not-allowed opacity-50',
      )}
    >
      {on && (icon ?? <Check className="h-4 w-4 shrink-0" aria-hidden="true" />)}
      <span className="min-w-0 break-words">{children}</span>
    </button>
  )
}

/** The express consent for one sensitive life area (24-CONSENT-WORDING section 2), unticked until the member ticks it. */
export function FocusConsentBox({ words, checked, onChange, disabled }: { words: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  const id = useId()
  return (
    <div className={clsx('mt-3 rounded-2xl px-4 py-3 ring-1', checked ? 'bg-brand-50 ring-brand-100' : 'bg-spark-50 ring-spark-200')} data-testid="focus-consent">
      <label htmlFor={id} className="flex items-start gap-3 text-sm text-ink-900">
        <input id={id} type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} className="mt-1 h-4 w-4 shrink-0 accent-brand-600" />
        <span>
          <span className="font-semibold">Use my {words} choices to personalize my Discover.</span>
          <span className="block text-meta text-ink-700">
            Private to me, never used for ads. I can withdraw this in Settings.{!checked && <strong> Not saved until ticked.</strong>}
          </span>
        </span>
      </label>
    </div>
  )
}

/** The eight groups of "What matters to you?", with the consent under each sensitive area once something in it is chosen. */
export function MattersPicker({
  groups,
  topics,
  focus,
  consented,
  onTopics,
  onFocus,
  onConsent,
}: {
  groups: MattersGroup[]
  topics: string[]
  focus: string[]
  consented: string[]
  onTopics: (v: string[]) => void
  onFocus: (v: string[]) => void
  onConsent: (dimension: string, on: boolean) => void
}) {
  const toggle = (list: string[], id: string) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id])
  return (
    <div className="space-y-5" data-testid="matters-picker">
      {groups.map((g) => {
        const everyday = g.id === EVERYDAY_GROUP
        const picked = g.choices.filter((c) => (everyday ? topics : focus).includes(c.id))
        return (
          <fieldset key={g.id} data-group={g.id}>
            <legend className="text-sm font-semibold text-ink-900">{g.heading}</legend>
            {everyday && <p className="mt-0.5 text-meta text-ink-600">Your interests. Shown on your profile, as they are today.</p>}
            <div className="mt-2 flex flex-wrap gap-2">
              {g.choices.map((c) => (
                <PickChip key={c.id} on={(everyday ? topics : focus).includes(c.id)} onClick={() => (everyday ? onTopics(toggle(topics, c.id)) : onFocus(toggle(focus, c.id)))}>
                  {c.label}
                </PickChip>
              ))}
            </div>
            {g.consent && picked.length > 0 && <FocusConsentBox words={g.consent.words} checked={consented.includes(g.id)} onChange={(on) => onConsent(g.id, on)} />}
          </fieldset>
        )
      })}
    </div>
  )
}

/** Up to three current priorities, from the chosen life-area choices. */
export function RightNowPicker({ choices, value, onChange }: { choices: Array<{ id: string; label: string }>; value: string[]; onChange: (v: string[]) => void }) {
  const full = value.length >= MAX_PRIORITIES
  return (
    <>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Right now">
        {choices.map((c) => {
          const on = value.includes(c.id)
          return (
            <PickChip
              key={c.id}
              on={on}
              disabled={!on && full}
              icon={<Star className="h-4 w-4 shrink-0 fill-current" aria-hidden="true" />}
              onClick={() => onChange(on ? value.filter((x) => x !== c.id) : [...value, c.id])}
            >
              {c.label}
            </PickChip>
          )
        })}
      </div>
      <p className="mt-3 text-meta font-semibold text-ink-700" role="status" data-testid="right-now-count">
        {value.length} of {MAX_PRIORITIES} chosen{full ? '. Untick one to swap.' : ''}
      </p>
    </>
  )
}
