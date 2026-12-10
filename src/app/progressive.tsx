import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Lock, X } from 'lucide-react'
import { Card, buttonClass } from '../components/ui'
import { Message } from '../public/auth/AuthUi'
import { messageFor } from './api'
import type { IntroductionChoice } from './api/focus'
import { useAppApi, useMaybeMyProfile } from './AppApiContext'
import { useLoad } from './components'
import { PickChip } from './memberSetup'
import { usePreferencesFlow } from './makeYours'
import { useFeaturesState } from './onboarding'
import { INTRODUCTION } from './preferencesModel'

/**
 * Progressive onboarding (SP-ACT-001 R1.10): the questions first run no
 * longer asks, each asked once where it matters. All of them are optional,
 * all of them stay in Settings, and each one can be put off with Not now.
 *
 *   * Intent (Learn / Connect / Create): on Create, the first time the member
 *     opens it (IntentPrompt). Saved with app_set_member_introduction.
 *   * What you share (expertise: topics and kinds of posts): on Create, once
 *     intent is answered or put off, while the creator profile is empty
 *     (SharingPrompt). It links to Settings › What you share, the creator
 *     settings, where the questions are.
 *   * What matters to you, with the express consent for sensitive life areas:
 *     a one-line "Tune For you" on Discover after a few visits
 *     (TuneDiscoverPrompt). It links to Settings › Make Splitpost yours, where
 *     each consent is asked next to its area and is unticked until ticked.
 *
 * Every prompt needs the 08 switches (focus_areas and member_preferences;
 * What you share also creator_profiles) and a data layer with the preference
 * calls. Otherwise (member Production today) nothing here renders or calls the
 * database. "Not now" is remembered on this device (an interface preference,
 * like the tips), so it never stores anything about the member's answers.
 */

type PromptKind = 'intent' | 'sharing' | 'tune' | 'inviter'

const promptKey = (kind: PromptKind, memberId: string) => `splitpost.tip.${kind}.${memberId}`

export function promptPutOff(kind: PromptKind, memberId: string): boolean {
  try {
    return window.localStorage.getItem(promptKey(kind, memberId)) !== null
  } catch {
    return false
  }
}

export function putOffPrompt(kind: PromptKind, memberId: string) {
  try {
    window.localStorage.setItem(promptKey(kind, memberId), 'later')
  } catch {
    // Without storage the prompt can show again on a later visit.
  }
}

/** Discover visits counted on this device, so Tune For you waits for a few. */
export const TUNE_AFTER_VISITS = 3
const visitsKey = (memberId: string) => `splitpost.tip.discover-visits.${memberId}`
function countVisit(memberId: string): number {
  try {
    const n = (Number(window.localStorage.getItem(visitsKey(memberId))) || 0) + 1
    window.localStorage.setItem(visitsKey(memberId), String(n))
    return n
  } catch {
    return 0
  }
}

// ---------------------------------------------------------------------------
// Create: intent, then what you share.

export function CreatePrompts() {
  const api = useAppApi()
  // Outside the members area (no profile) nothing is asked.
  const profile = useMaybeMyProfile()?.profile ?? { id: '' }
  const flow = usePreferencesFlow()
  // The flow is a new object on every render: the request depends on what it says, not on its identity.
  const on = !!flow
  const creatorOn = !!flow?.creator
  const [intentClosed, setIntentClosed] = useState(() => promptPutOff('intent', profile.id))
  const [sharingClosed, setSharingClosed] = useState(() => promptPutOff('sharing', profile.id))
  const state = useLoad(async () => {
    const prefs = api.memberPreferences
    if (!on || !prefs || !profile.id) return null
    const [focus, creator] = await Promise.all([prefs.myFocus().catch(() => null), creatorOn ? prefs.myCreatorProfile().catch(() => null) : Promise.resolve(null)])
    return { focus, creator }
  }, [on, creatorOn, api, profile.id])
  const [answered, setAnswered] = useState(false)
  if (!state.data) return null
  const { focus, creator } = state.data
  const askIntent = !!focus?.available && focus.introduction.length === 0 && !intentClosed && !answered
  if (askIntent)
    return (
      <IntentPrompt
        onSaved={() => setAnswered(true)}
        onLater={() => {
          putOffPrompt('intent', profile.id)
          setIntentClosed(true)
        }}
      />
    )
  const askSharing = !!creator?.available && creator.subjects.length + creator.purposes.length === 0 && !sharingClosed
  return (
    <>
      {answered && (
        <p className="mb-3 rounded-2xl bg-success-tint px-4 py-3 text-sm text-success" role="status" data-testid="intent-saved">
          Saved. Change it any time in Settings › Make Splitpost yours.
        </p>
      )}
      {askSharing && (
        <SharingPrompt
          onLater={() => {
            putOffPrompt('sharing', profile.id)
            setSharingClosed(true)
          }}
        />
      )}
    </>
  )
}

function IntentPrompt({ onSaved, onLater }: { onSaved: () => void; onLater: () => void }) {
  const api = useAppApi()
  const [chosen, setChosen] = useState<IntroductionChoice[]>([])
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  async function save() {
    const prefs = api.memberPreferences
    if (!prefs) return
    setBusy(true)
    setProblem(null)
    try {
      await prefs.setIntroduction(chosen)
      onSaved()
    } catch (e) {
      setProblem(messageFor(e))
      setBusy(false)
    }
  }
  return (
    <section aria-labelledby="intent-prompt-title" className="mb-3" data-testid="intent-prompt">
      <Card className="p-4 ring-1 ring-brand-100">
        <div className="flex items-start justify-between gap-3">
          <h2 id="intent-prompt-title" className="font-display text-base font-extrabold text-ink-900">
            What would you like to do on Splitpost?
          </h2>
          <button type="button" onClick={onLater} className="-mr-2 -mt-1 grid h-10 w-10 shrink-0 place-items-center rounded-full text-ink-500 hover:bg-ink-100" aria-label="Not now">
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>
        <p className="mt-1 text-meta text-ink-700">Optional. Choose any; every account can do all three. It only shapes your suggestions.</p>
        <div className="mt-3 flex flex-wrap gap-2" role="group" aria-labelledby="intent-prompt-title">
          {INTRODUCTION.map((t) => (
            <PickChip key={t.id} on={chosen.includes(t.id)} onClick={() => setChosen(chosen.includes(t.id) ? chosen.filter((x) => x !== t.id) : [...chosen, t.id])}>
              {t.name}
            </PickChip>
          ))}
        </div>
        {problem && (
          <div className="mt-3">
            <Message tone="error">{problem}</Message>
          </div>
        )}
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <button type="button" onClick={() => void save()} disabled={busy || chosen.length === 0} className={buttonClass('primary', 'sm')}>
            {busy ? 'Saving…' : 'Save'}
          </button>
          <button type="button" onClick={onLater} className="text-sm font-semibold text-ink-600 underline underline-offset-2">
            Not now
          </button>
        </div>
      </Card>
    </section>
  )
}

function SharingPrompt({ onLater }: { onLater: () => void }) {
  return (
    <section aria-labelledby="sharing-prompt-title" className="mb-3" data-testid="sharing-prompt">
      <Card className="p-4 ring-1 ring-brand-100">
        <div className="flex items-start justify-between gap-3">
          <h2 id="sharing-prompt-title" className="font-display text-base font-extrabold text-ink-900">
            Tell people what you post about?
          </h2>
          <button type="button" onClick={onLater} className="-mr-2 -mt-1 grid h-10 w-10 shrink-0 place-items-center rounded-full text-ink-500 hover:bg-ink-100" aria-label="Not now">
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>
        <p className="mt-1 text-meta text-ink-700">
          Optional. Your topics and the kind of posts you make help us suggest your posts to people who'd enjoy them. Private until you choose to show them.
        </p>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <Link to="/app/settings/sharing" className={buttonClass('primary', 'sm')}>
            Add in Settings
          </Link>
          <button type="button" onClick={onLater} className="text-sm font-semibold text-ink-600 underline underline-offset-2">
            Not now
          </button>
        </div>
      </Card>
    </section>
  )
}

// ---------------------------------------------------------------------------
// Discover: Tune For you (what matters to you and its consents).

export function TuneDiscoverPrompt() {
  const api = useAppApi()
  // Outside the members area (no profile) nothing is asked.
  const profile = useMaybeMyProfile()?.profile ?? { id: '' }
  const flow = usePreferencesFlow()
  // SP-UX-002 v1.3 S4: while ux13_my_interests is on, My Interests takes the place of Tune For you.
  const myInterests = useFeaturesState()?.ux13MyInterests === true
  const [visits, setVisits] = useState(0)
  const [closed, setClosed] = useState(() => promptPutOff('tune', profile.id))
  useEffect(() => {
    if (profile.id) setVisits(countVisit(profile.id))
  }, [profile.id])
  const eligible = !myInterests && !!flow && !!profile.id && visits >= TUNE_AFTER_VISITS && !closed
  const state = useLoad(async () => {
    const prefs = api.memberPreferences
    if (!eligible || !prefs) return false
    const f = await prefs.myFocus().catch(() => null)
    return !!f?.available && f.selections.length === 0 && !f.personalisationPaused
  }, [eligible, api])
  if (!eligible || !state.data) return null
  return (
    <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-2xl bg-brand-50 px-4 py-2.5 text-sm text-brand-900 ring-1 ring-brand-100" data-testid="tune-discover">
      <Lock className="h-4 w-4 shrink-0" aria-hidden="true" />
      <p className="min-w-0 flex-1">Tune For you: tell us what matters to you. Private to you; sensitive areas are used only if you tick to allow it.</p>
      <Link to="/app/settings/discover" className="font-semibold text-brand-700 underline underline-offset-2">
        Tune For you
      </Link>
      <button
        type="button"
        onClick={() => {
          putOffPrompt('tune', profile.id)
          setClosed(true)
        }}
        className="font-semibold text-ink-600 underline underline-offset-2"
      >
        Not now
      </button>
    </div>
  )
}
