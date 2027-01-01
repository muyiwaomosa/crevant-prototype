import clsx from 'clsx'
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { Camera, Check } from 'lucide-react'
import { Card, buttonClass } from '../components/ui'
import { Message, Spinner } from '../public/auth/AuthUi'
import { messageFor, type MyDetails } from './api'
import type { IntroductionChoice, MyFocus } from './api/focus'
import { useAppApi, useMyProfile } from './AppApiContext'
import { AvatarEditor, PICTURE_UPDATED, PictureAvatar, useHasPicture } from './avatars'
import { INTRODUCTION, LIFTED_TOPIC_LIMIT, type PreferencesFlow } from './preferencesModel'
import { InterestsSetup, SETUP_STEPS, SetupProgress } from './profileDetails'
import { OfficialFollowNotice } from './official'

/**
 * First run after the name step (founder-approved onboarding correction, on
 * SP-ACT-001 R1.10): what brings you to Splitpost and your interests; then
 * an optional profile picture (founder profile directive, section B3: always
 * last, skippable, uses the same avatar Edge Function as Edit profile); then
 * Discover. "What matters to you right now?" and "What do you love to share?"
 * were taken out (founder, Dec 31, 2026: they feel unnecessary when joining).
 * What they saved is kept: What you share stays in Settings, and so does Make
 * Splitpost yours while My Interests (ux13_my_interests) has not replaced it.
 *
 * Every question reuses what Settings already saves, with the same calls:
 *   * what brings you: app_set_member_introduction (memberPreferences.setIntroduction)
 *   * interests: app_set_profile_details (saveDetails), which also marks setup done
 *
 * The first needs the 08 switches (focus_areas and member_preferences) and a
 * data layer with the preference calls. Without them first run is the name,
 * the interests and the picture. Saving interests marks setup done on the
 * server, so the picture still to do is remembered on this device until they
 * finish: an interrupted member resumes there.
 */

type Stage = 'intention' | 'interests' | 'photo'

const stageKey = (memberId: string) => `splitpost.first-run.${memberId}`

/**
 * The step after interests still to do on this device (the optional 'photo'), or null. A member interrupted on one of
 * the two steps taken out ('aspirations', 'creator') goes on with the picture.
 */
export function pendingFirstRunStage(memberId: string): 'photo' | null {
  try {
    const v = window.localStorage.getItem(stageKey(memberId))
    return v === 'aspirations' || v === 'creator' || v === 'photo' ? 'photo' : null
  } catch {
    return null
  }
}

function rememberStage(memberId: string, stage: 'photo' | null) {
  try {
    if (stage) window.localStorage.setItem(stageKey(memberId), stage)
    else window.localStorage.removeItem(stageKey(memberId))
  } catch {
    // Without storage an interrupted member goes straight in next time; every question stays in Settings.
  }
}

/** The step labels of the progress bar. */
const LABELS = { name: SETUP_STEPS[0], intention: 'What brings you', interests: SETUP_STEPS[1], photo: 'Profile picture' }

export function FirstRunFlow({
  memberId,
  details,
  flow,
  onFinished,
}: {
  memberId: string
  details: MyDetails
  flow: PreferencesFlow | null
  onFinished: () => void
}) {
  const api = useAppApi()
  const prefs = flow ? api.memberPreferences : undefined
  const [focus, setFocus] = useState<MyFocus | null | undefined>(prefs ? undefined : null)
  const [stage, setStage] = useState<Stage | null>(null)
  // Resumed from this device's record (the server already says setup is done): the photo step is skipped if the
  // member has a picture by now, added on another device, so a finished step is never shown again.
  const [resumed, setResumed] = useState(false)
  const [intro, setIntro] = useState<IntroductionChoice[]>([])
  useEffect(() => {
    if (!prefs) return
    let live = true
    prefs.myFocus().then(
      (f) => live && setFocus(f),
      () => live && setFocus(null),
    )
    return () => {
      live = false
    }
  }, [prefs])
  const focusOn = !!prefs && !!focus?.available
  useEffect(() => {
    if (focus === undefined || stage !== null) return
    setIntro(focus?.introduction ?? [])
    const pending = details.onboarded ? pendingFirstRunStage(memberId) : null
    if (pending) {
      setResumed(true)
      setStage(pending)
    }
    else if (details.onboarded) {
      rememberStage(memberId, null)
      onFinished()
    } else setStage(focusOn && (focus?.introduction.length ?? 0) === 0 ? 'intention' : 'interests')
  }, [focus, focusOn, stage, details.onboarded, memberId, onFinished])

  if (focus === undefined || stage === null)
    return (
      <main id="main" className="px-4 py-16">
        <div className="mx-auto max-w-md">
          <Spinner label="Getting things ready…" />
        </div>
      </main>
    )

  // Founder directive B3: the optional photo step is always the last, immediately before the member enters Splitpost.
  const steps: Array<keyof typeof LABELS> = [
    'name',
    ...(focusOn ? (['intention'] as const) : []),
    'interests',
    'photo',
  ]
  const progress = (s: Stage) => ({ step: steps.indexOf(s) + 1, total: steps.length })
  const finish = () => {
    rememberStage(memberId, null)
    onFinished()
  }
  if (stage === 'intention')
    return (
      <IntentionStep
        progress={progress('intention')}
        initial={intro}
        onSaved={(chosen) => {
          setIntro(chosen)
          setStage('interests')
        }}
      />
    )
  if (stage === 'interests')
    return (
      <InterestsSetup
        initial={details}
        lifted={flow ? { max: LIFTED_TOPIC_LIMIT } : undefined}
        progress={progress('interests')}
        onDone={() => {
          rememberStage(memberId, 'photo')
          setStage('photo')
        }}
      />
    )
  return <PhotoStep progress={progress('photo')} resumed={resumed} onDone={finish} />
}

// ---------------------------------------------------------------------------
// Let's put a face to your name (founder directive B3): optional, the last step, never required for anything.

export const PHOTO_STEP = {
  headline: "Let's put a face to your name.",
  supporting: 'Help people recognize you and make your Splitpost profile feel like you.',
  caption: 'Make your profile yours.',
  primary: 'Add profile picture',
  secondary: "I'll do this later",
  skip: 'Skip for now',
} as const

function PhotoStep({ progress, resumed = false, onDone }: { progress: { step: number; total: number }; resumed?: boolean; onDone: () => void }) {
  const { profile } = useMyProfile()
  const known = useHasPicture(profile.id)
  const has = known === true
  const [checked, setChecked] = useState(!resumed)
  const skipped = useRef(false)
  useEffect(() => {
    if (checked || known === undefined || skipped.current) return
    if (known) {
      skipped.current = true
      onDone()
    } else setChecked(true)
  }, [checked, known, onDone])
  const [open, setOpen] = useState(false)
  const headingId = useId()
  useEffect(() => {
    if (checked) document.getElementById(headingId)?.focus()
  }, [headingId, checked])
  if (!checked)
    return (
      <main id="main" className="px-4 py-16">
        <div className="mx-auto max-w-md">
          <Spinner label="Getting things ready…" />
        </div>
      </main>
    )
  return (
    <main id="main" className="px-4 py-8 sm:py-14" data-testid="first-run-photo">
      <div className="mx-auto max-w-md space-y-5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <SetupProgress step={progress.step} total={progress.total} label={LABELS.photo} note="optional" />
          </div>
          <button type="button" onClick={onDone} className="-mr-2 -mt-2 inline-flex min-h-11 items-center rounded-full px-3 text-sm font-semibold text-brand-700 hover:bg-brand-50" data-testid="photo-skip">
            {PHOTO_STEP.skip}
          </button>
        </div>
        <Card className="space-y-6 p-6 text-center sm:p-8">
          <div className="space-y-2">
            <h1 id={headingId} tabIndex={-1} className="font-display text-title-lg font-extrabold leading-tight tracking-[-0.015em] text-sp-identity-ink outline-none">
              {PHOTO_STEP.headline}
            </h1>
            <p className="text-body leading-relaxed text-sp-identity-muted">{PHOTO_STEP.supporting}</p>
          </div>
          <div className="flex flex-col items-center gap-3">
            <button
              type="button"
              onClick={() => setOpen(true)}
              aria-label={PHOTO_STEP.primary}
              aria-haspopup="dialog"
              className="relative grid size-40 place-items-center rounded-full bg-sp-topic-chip text-brand-600 ring-4 ring-paper focus:outline-none focus-visible:ring-brand-300"
              data-testid="photo-placeholder"
            >
              {has ? <PictureAvatar id={profile.id} name={profile.displayName} size={160} /> : <Camera className="size-12" aria-hidden="true" strokeWidth={1.75} />}
              <span className="absolute bottom-1 right-1 grid size-11 place-items-center rounded-full bg-brand-600 text-paper ring-4 ring-card" aria-hidden="true">
                <Camera className="size-5" strokeWidth={2.25} />
              </span>
            </button>
            <p className="text-meta font-semibold text-sp-identity-ink">{PHOTO_STEP.caption}</p>
          </div>
          <div className="grid gap-2">
            <button type="button" onClick={() => setOpen(true)} aria-haspopup="dialog" className={`${buttonClass('primary', 'lg')} w-full`} data-testid="photo-add">
              {PHOTO_STEP.primary}
            </button>
            <button type="button" onClick={onDone} className={`${buttonClass('ghost', 'lg')} w-full text-brand-700`} data-testid="photo-later">
              {PHOTO_STEP.secondary}
            </button>
          </div>
        </Card>
      </div>
      {/* The one Profile picture sheet; after the server confirms a picture, the member goes straight in. */}
      {open && (
        <AvatarEditor
          open
          hasPicture={has}
          onClose={(message) => {
            setOpen(false)
            if (message === PICTURE_UPDATED) onDone()
          }}
        />
      )}
    </main>
  )
}

// ---------------------------------------------------------------------------
// The frame every step shares, as the interests step draws it.

function StepFrame({
  progress,
  label,
  optional,
  title,
  intro,
  children,
  testId,
}: {
  progress: { step: number; total: number }
  label: string
  optional?: boolean
  title: string
  intro: ReactNode
  children: ReactNode
  testId: string
}) {
  const headingId = useId()
  useEffect(() => {
    document.getElementById(headingId)?.focus()
  }, [headingId])
  return (
    <main id="main" className="px-4 py-8 sm:py-14" data-testid={testId}>
      <div className="mx-auto max-w-md space-y-5">
        <SetupProgress step={progress.step} total={progress.total} label={label} note={optional ? 'optional' : undefined} />
        <Card className="space-y-5 p-5 sm:p-6">
          <div className="space-y-2">
            <h1 id={headingId} tabIndex={-1} className="font-display text-2xl font-extrabold text-ink-900 outline-none">
              {title}
            </h1>
            <p className="text-body leading-relaxed text-ink-700">{intro}</p>
          </div>
          {children}
        </Card>
        <OfficialFollowNotice />
      </div>
    </main>
  )
}

// ---------------------------------------------------------------------------
// What brings you to Splitpost? (the optional introduction, app_set_member_introduction)

function IntentionStep({ progress, initial, onSaved }: { progress: { step: number; total: number }; initial: IntroductionChoice[]; onSaved: (c: IntroductionChoice[]) => void }) {
  const api = useAppApi()
  const [chosen, setChosen] = useState<IntroductionChoice[]>(initial)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const groupId = useId()
  async function save() {
    const prefs = api.memberPreferences
    if (!prefs || chosen.length === 0) return
    setBusy(true)
    setProblem(null)
    try {
      await prefs.setIntroduction(chosen)
      onSaved(chosen)
    } catch (e) {
      setProblem(messageFor(e))
      setBusy(false)
    }
  }
  return (
    <StepFrame progress={progress} label={LABELS.intention} title="What brings you to Splitpost?" intro={<span id={groupId}>Select all that apply.</span>} testId="first-run-intention">
      <div className="grid gap-3" role="group" aria-labelledby={groupId}>
        {INTRODUCTION.map((t) => {
          const on = chosen.includes(t.id)
          return (
            <button
              key={t.id}
              type="button"
              aria-pressed={on}
              onClick={() => setChosen(on ? chosen.filter((x) => x !== t.id) : [...chosen, t.id])}
              className={clsx(
                'flex min-h-14 w-full items-center justify-between gap-3 rounded-2xl border-2 px-4 text-left text-body font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-300',
                on ? 'border-brand-700 bg-brand-50 text-brand-800' : 'border-ink-200 bg-white text-ink-900 hover:border-ink-300',
              )}
            >
              <span>{t.name}</span>
              <span
                aria-hidden="true"
                className={clsx('grid h-6 w-6 shrink-0 place-items-center rounded-full border-2', on ? 'border-brand-700 bg-brand-700 text-white' : 'border-ink-300 bg-white')}
              >
                {on && <Check className="h-4 w-4" />}
              </span>
            </button>
          )
        })}
      </div>
      {problem && <Message tone="error">{problem}</Message>}
      <div className="flex justify-end">
        <button type="button" disabled={busy || chosen.length === 0} onClick={() => void save()} className={buttonClass('primary')}>
          {busy ? 'Saving…' : 'Continue'}
        </button>
      </div>
    </StepFrame>
  )
}
