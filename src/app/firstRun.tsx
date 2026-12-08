import clsx from 'clsx'
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { Camera, Check } from 'lucide-react'
import { Card, buttonClass } from '../components/ui'
import { Message, Spinner } from '../public/auth/AuthUi'
import { messageFor, type MyDetails } from './api'
import type { IntroductionChoice, MyFocus } from './api/focus'
import type { CreatorProfile } from './api/creatorProfile'
import type { Taxonomy } from './api/taxonomy'
import { useAppApi, useMyProfile } from './AppApiContext'
import { AvatarEditor, PICTURE_UPDATED, PictureAvatar, useHasPicture } from './avatars'
import { FocusConsentBox, PickChip } from './memberSetup'
import {
  EVERYDAY_GROUP,
  INTRODUCTION,
  LIFTED_TOPIC_LIMIT,
  backgroundChoices,
  focusToSave,
  groupOf,
  mattersGroups,
  postKinds,
  prefilledSubjects,
  purposesOf,
  relevantGroupsFirst,
  subjectChoices,
  type PreferencesFlow,
} from './preferencesModel'
import { InterestsSetup, SETUP_STEPS, SetupProgress, useTopics } from './profileDetails'
import { OfficialFollowNotice } from './official'

/**
 * First run after the name step (founder-approved onboarding correction, on
 * SP-ACT-001 R1.10): what brings you to Splitpost, your interests, what
 * matters to you right now (optional) and, only for members who chose Create
 * and share, what they share; then an optional profile picture (founder
 * profile directive, section B3: always last, skippable, uses the same
 * avatar Edge Function as Edit profile); then Discover.
 *
 * Every question reuses what Settings already saves, with the same calls:
 *   * what brings you: app_set_member_introduction (memberPreferences.setIntroduction)
 *   * interests: app_set_profile_details (saveDetails), which also marks setup done
 *   * what matters: app_grant_focus_consent and app_set_focus_areas (private, never used for ads)
 *   * what you share: app_set_creator_profile (subjects, purposes and background; private until shown)
 *
 * The first, third and fourth need the 08 switches (focus_areas and
 * member_preferences; what you share also creator_profiles) and a data layer
 * with the preference calls. Without them (member Production today) first run
 * is the name and the interests, as before. Saving interests marks setup done
 * on the server, so which later step a member is on is remembered on this
 * device until they finish: an interrupted member resumes there.
 */

type Stage = 'intention' | 'interests' | 'aspirations' | 'creator' | 'photo'
type Later = 'aspirations' | 'creator' | 'photo'

const stageKey = (memberId: string) => `splitpost.first-run.${memberId}`

/** A step after interests still to do on this device ('aspirations', 'creator' or the optional 'photo'), or null. */
export function pendingFirstRunStage(memberId: string): Later | null {
  try {
    const v = window.localStorage.getItem(stageKey(memberId))
    return v === 'aspirations' || v === 'creator' || v === 'photo' ? v : null
  } catch {
    return null
  }
}

function rememberStage(memberId: string, stage: Later | null) {
  try {
    if (stage) window.localStorage.setItem(stageKey(memberId), stage)
    else window.localStorage.removeItem(stageKey(memberId))
  } catch {
    // Without storage an interrupted member goes straight in next time; every question stays in Settings.
  }
}

/** The step labels of the progress bar. */
const LABELS = { name: SETUP_STEPS[0], intention: 'What brings you', interests: SETUP_STEPS[1], aspirations: 'What matters', creator: 'What you share', photo: 'Profile picture' }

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
  const [interests, setInterests] = useState<string[]>(details.topics)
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
    // The photo step needs no switch; the others resume only while their switches are on.
    if (pending === 'photo' || (pending && focusOn)) {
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

  const creates = focusOn && !!flow?.creator && intro.includes('create_share')
  // Founder directive B3: the optional photo step is always the last, immediately before the member enters Splitpost.
  const steps: Array<keyof typeof LABELS> = [
    'name',
    ...(focusOn ? (['intention'] as const) : []),
    'interests',
    ...(focusOn ? (['aspirations'] as const) : []),
    ...(creates ? (['creator'] as const) : []),
    'photo',
  ]
  const progress = (s: Stage) => ({ step: steps.indexOf(s) + 1, total: steps.length })
  const finish = () => {
    rememberStage(memberId, null)
    onFinished()
  }
  const after = (s: Stage) => {
    const next: Stage | null =
      s === 'intention'
        ? 'interests'
        : s === 'interests' && focusOn
          ? 'aspirations'
          : (s === 'interests' || s === 'aspirations') && creates
            ? 'creator'
            : s === 'photo'
              ? null
              : 'photo'
    if (!next) return finish()
    if (next === 'aspirations' || next === 'creator' || next === 'photo') rememberStage(memberId, next)
    setStage(next)
  }

  if (stage === 'intention')
    return (
      <IntentionStep
        progress={progress('intention')}
        initial={intro}
        onSaved={(chosen) => {
          setIntro(chosen)
          // Create and share decides whether the last step is asked, so the next stage is worked out with the new answer.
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
        onDone={(t) => {
          setInterests(t)
          after('interests')
        }}
      />
    )
  if (stage === 'aspirations') return <AspirationsStep progress={progress('aspirations')} interests={interests} focus={focus} onDone={() => after('aspirations')} />
  if (stage === 'creator') return <CreatorStep progress={progress('creator')} interests={interests} onDone={() => after('creator')} />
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

// ---------------------------------------------------------------------------
// What matters to you right now? (the private focus areas, app_set_focus_areas)

function useTaxonomy() {
  const api = useAppApi()
  const [t, setT] = useState<Taxonomy | null | undefined>(undefined)
  useEffect(() => {
    const prefs = api.memberPreferences
    if (!prefs) return setT(null)
    let live = true
    prefs.taxonomy().then(
      (x) => live && setT(x && x.available ? x : null),
      () => live && setT(null),
    )
    return () => {
      live = false
    }
  }, [api])
  return t
}

function SkipButton({ onClick, disabled }: { onClick: () => void; disabled: boolean }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} className={buttonClass('secondary')} data-testid="first-run-skip">
      Skip for now
    </button>
  )
}

function AspirationsStep({ progress, interests, focus, onDone }: { progress: { step: number; total: number }; interests: string[]; focus: MyFocus | null; onDone: () => void }) {
  const api = useAppApi()
  const taxonomy = useTaxonomy()
  const { topics } = useTopics()
  const was = (focus?.consents ?? []).filter((c) => !c.endedAt).map((c) => c.dimension)
  const [chosen, setChosen] = useState<string[]>((focus?.selections ?? []).map((s) => s.id))
  const [consented, setConsented] = useState<string[]>(was)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  // The life areas only: interests were the step before.
  const groups = useMemo(
    () =>
      taxonomy
        ? relevantGroupsFirst(
            mattersGroups(taxonomy.nodes, topics ?? null).filter((g) => g.id !== EVERYDAY_GROUP),
            taxonomy.nodes,
            taxonomy.mappings,
            interests,
          )
        : [],
    [taxonomy, topics, interests],
  )
  const priorities = (focus?.selections ?? []).filter((s) => s.priority).map((s) => s.id)
  async function save() {
    const prefs = api.memberPreferences
    if (!prefs) return onDone()
    setBusy(true)
    setProblem(null)
    try {
      // As Settings › Make Splitpost yours saves them: consent first for a sensitive area, only when something in it is chosen.
      for (const g of groups) {
        if (g.consent && consented.includes(g.id) && !was.includes(g.id) && chosen.some((id) => groupOf(groups, id)?.id === g.id))
          await prefs.grantFocusConsent(g.id, g.consent.textId)
      }
      const keep = consented.filter((d) => was.includes(d) || chosen.some((id) => groupOf(groups, id)?.id === d))
      await prefs.setFocusAreas(focusToSave(groups, chosen, keep, priorities))
    } catch (e) {
      setProblem(messageFor(e))
      setBusy(false)
      return
    }
    onDone()
  }
  const toggle = (id: string) => setChosen((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id]))
  return (
    <StepFrame progress={progress} label={LABELS.aspirations} optional title="What matters to you right now?" intro="Help us make Splitpost more relevant to you." testId="first-run-aspirations">
      <p className="text-meta text-ink-600">Private to you and never used for ads. You can change these any time in Settings.</p>
      {taxonomy === undefined && <Spinner label="Loading…" />}
      {taxonomy === null && <Message tone="info">This isn't available right now. You can add it later in Settings.</Message>}
      {groups.length > 0 && (
        <div className="space-y-5" data-testid="aspirations-picker">
          {groups.map((g) => {
            const picked = g.choices.some((c) => chosen.includes(c.id))
            return (
              <fieldset key={g.id} data-group={g.id}>
                <legend className="text-sm font-semibold text-ink-900">{g.heading}</legend>
                <div className="mt-2 flex flex-wrap gap-2">
                  {g.choices.map((c) => (
                    <PickChip key={c.id} on={chosen.includes(c.id)} onClick={() => toggle(c.id)}>
                      {c.label}
                    </PickChip>
                  ))}
                </div>
                {g.consent && picked && (
                  <FocusConsentBox
                    words={g.consent.words}
                    checked={consented.includes(g.id)}
                    onChange={(on) => setConsented((c) => (on ? [...c, g.id] : c.filter((x) => x !== g.id)))}
                  />
                )}
              </fieldset>
            )
          })}
        </div>
      )}
      {problem && <Message tone="error">{problem}</Message>}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SkipButton onClick={onDone} disabled={busy} />
        <button type="button" disabled={busy || !taxonomy} onClick={() => void save()} className={buttonClass('primary')}>
          {busy ? 'Saving…' : 'Continue'}
        </button>
      </div>
    </StepFrame>
  )
}

// ---------------------------------------------------------------------------
// What you share (the creator profile, app_set_creator_profile), only after Create and share.

function CreatorStep({ progress, interests, onDone }: { progress: { step: number; total: number }; interests: string[]; onDone: () => void }) {
  const api = useAppApi()
  const taxonomy = useTaxonomy()
  const [profile, setProfile] = useState<CreatorProfile | null | undefined>(undefined)
  const [subjects, setSubjects] = useState<string[] | null>(null)
  const [kinds, setKinds] = useState<string[]>([])
  const [background, setBackground] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  useEffect(() => {
    const prefs = api.memberPreferences
    if (!prefs) return setProfile(null)
    let live = true
    prefs.myCreatorProfile().then(
      (p) => live && setProfile(p),
      () => live && setProfile(null),
    )
    return () => {
      live = false
    }
  }, [api])
  const nodes = taxonomy?.nodes ?? []
  // Topics start from the interests just chosen (standard ones only), as Settings › What you share does.
  useEffect(() => {
    if (!taxonomy || profile === undefined || subjects !== null) return
    const stored = (profile?.subjects ?? []).filter((s) => s.kind === 'interest').map((s) => s.id)
    setSubjects(stored.length > 0 ? stored : prefilledSubjects(taxonomy.nodes, interests))
    setBackground((profile?.background ?? []).filter((b) => !b.subject).map((b) => b.type))
  }, [taxonomy, profile, subjects, interests])
  const available = !!taxonomy && !!profile?.available
  const chosenSubjects = subjects ?? []
  async function save() {
    const prefs = api.memberPreferences
    if (!prefs || !available) return onDone()
    setBusy(true)
    setProblem(null)
    try {
      // Background stored with a subject (not offered here) is kept as it is.
      const withSubject = (profile?.background ?? []).filter((b) => b.subject).map((b) => ({ type: b.type, subject: b.subject, consentTextId: b.consentTextId ?? null }))
      const topicsKept = (profile?.subjects ?? []).filter((s) => s.kind === 'topic' && chosenSubjects.includes(nodes.find((n) => n.id === s.id)?.parent ?? '')).map((s) => s.id)
      await prefs.saveCreatorProfile({
        subjects: [...chosenSubjects, ...topicsKept],
        purposes: purposesOf(kinds, nodes),
        background: [...background.map((type) => ({ type })), ...withSubject],
      })
    } catch (e) {
      setProblem(messageFor(e))
      setBusy(false)
      return
    }
    onDone()
  }
  const toggle = (list: string[], id: string) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id])
  const loading = taxonomy === undefined || profile === undefined || (available && subjects === null)
  return (
    <StepFrame progress={progress} label={LABELS.creator} optional title="What do you love to share?" intro="Private until you choose to show it. Change it any time in Settings › What you share." testId="first-run-creator">
      {loading && <Spinner label="Loading…" />}
      {!loading && !available && <Message tone="info">This isn't available right now. You can add it later in Settings.</Message>}
      {!loading && available && (
        <div className="space-y-6">
          <div className="flex flex-wrap gap-2" role="group" aria-label="What do you love to share?" data-testid="creator-subjects">
            {subjectChoices(nodes).map((s) => (
              <PickChip key={s.id} on={chosenSubjects.includes(s.id)} onClick={() => setSubjects(toggle(chosenSubjects, s.id))}>
                {s.label}
              </PickChip>
            ))}
          </div>
          <fieldset data-testid="creator-kinds">
            <legend className="font-display text-lg font-bold text-ink-900">How do you like to share?</legend>
            <div className="mt-2 flex flex-wrap gap-2">
              {postKinds(nodes).map((k) => (
                <PickChip key={k.id} on={kinds.includes(k.id)} onClick={() => setKinds(toggle(kinds, k.id))}>
                  {k.name}
                </PickChip>
              ))}
            </div>
          </fieldset>
          <fieldset data-testid="creator-background">
            <legend className="font-display text-lg font-bold text-ink-900">What shapes your perspective?</legend>
            <div className="mt-2 flex flex-wrap gap-2">
              {backgroundChoices(nodes).map((b) => (
                <PickChip key={b.id} on={background.includes(b.id)} onClick={() => setBackground(toggle(background, b.id))}>
                  {b.label}
                </PickChip>
              ))}
            </div>
          </fieldset>
        </div>
      )}
      {problem && <Message tone="error">{problem}</Message>}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SkipButton onClick={onDone} disabled={busy} />
        <button type="button" disabled={busy || loading} onClick={() => void save()} className={buttonClass('primary')}>
          {busy ? 'Saving…' : 'Continue'}
        </button>
      </div>
    </StepFrame>
  )
}
