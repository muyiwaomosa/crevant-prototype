import clsx from 'clsx'
import { useEffect, useId, useMemo, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { BookOpen, Check, Clock, Lock, PenLine, Sparkles, Star, Users } from 'lucide-react'
import { Card, buttonClass } from '../components/ui'
import { Message, Spinner } from '../public/auth/AuthUi'
import { messageFor, type MyDetails, type Topic } from './api'
import type { IntroductionChoice, MyFocus } from './api/focus'
import type { MemberPreferencesApi } from './api/memberPreferences'
import type { TaxonomyNode } from './api/taxonomy'
import { useAppApi } from './AppApiContext'
import { SetupProgress, SuggestedPeople, useTopics } from './profileDetails'
import { InviterCard } from './onboarding'
import { OfficialFollowCard, OfficialFollowNotice } from './official'
import {
  EVERYDAY_GROUP,
  INTRODUCTION,
  MAX_PRIORITIES,
  focusToSave,
  groupOf,
  mattersGroups,
  postKinds,
  prefilledSubjects,
  purposesOf,
  specialtiesOf,
  subjectChoices,
  type MattersGroup,
  type PreferencesFlow,
} from './preferencesModel'

/**
 * First-time setup, 08-UX-PREVIEWS revision 3 ("Onboarding: one recommended
 * flow", screens 00o02 to 00o09), after the unchanged name step. Shown only
 * while focus_areas and member_preferences are on (creator steps also need
 * creator_profiles); otherwise MemberArea keeps the BL-005 setup
 * (DetailsSetup). Every step after the name can be skipped. Only Create and
 * share adds steps. The member's answers are saved as they go: the
 * introduction (app_set_member_introduction), interests with the profile
 * details (which also marks setup done, as BL-005 does), focus areas with
 * their consents and priorities, and the creator profile.
 */

type Step = 'intro' | 'matters' | 'now' | 'share' | 'purpose' | 'people' | 'done'

const STEP_LABEL: Record<Exclude<Step, 'done'>, string> = {
  intro: "What you'd like to do",
  matters: 'What matters to you',
  now: 'Right now',
  share: 'What you love to share',
  purpose: 'Kind of posts',
  people: 'People you might like',
}
const OPTIONAL: Step[] = ['intro', 'now']
const estimate = (n: number) => (n <= 5 ? 'about 1 minute' : 'under 2 minutes')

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

/** The value proposition, at the start of the flow. */
function ValueProposition() {
  return (
    <div className="rounded-2xl bg-brand-50 px-4 py-3 ring-1 ring-brand-100" data-testid="value-proposition">
      <p className="font-display text-subhead font-extrabold leading-snug text-brand-800">
        Discover what matters. <span className="text-ink-800">Stay connected.</span> <span className="text-spark-600">Get rewarded.</span>
      </p>
      <p className="mt-1 text-meta font-semibold text-brand-700">Don't just post. Get your split.</p>
    </div>
  )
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

export function PreferencesSetup({ initial, flow, onDone }: { initial: MyDetails; flow: PreferencesFlow; onDone: () => void }) {
  const api = useAppApi()
  const prefs = api.memberPreferences
  const { topics: topicList } = useTopics()
  const nodes = usePreferenceTaxonomy(true)
  const [step, setStep] = useState<Step>('intro')
  const [intro, setIntro] = useState<IntroductionChoice[]>([])
  const [topics, setTopics] = useState<string[]>(initial.topics)
  const [focus, setFocus] = useState<string[]>([])
  const [consented, setConsented] = useState<string[]>([])
  const [priorities, setPriorities] = useState<string[]>([])
  const [subjects, setSubjects] = useState<string[] | null>(null)
  const [specialties, setSpecialties] = useState<string[]>([])
  const [kinds, setKinds] = useState<string[]>([])
  const [skippedAll, setSkippedAll] = useState(false)
  const [saved, setSaved] = useState(false)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const headingId = useId()

  // Anything already stored (a member who started setup before) is the starting point.
  useEffect(() => {
    const prefs = api.memberPreferences
    if (!prefs) return
    let live = true
    prefs.myFocus().then(
      (f: MyFocus | null) => {
        if (!live || !f?.available) return
        setIntro(f.introduction)
        setFocus(f.selections.map((s) => s.id))
        setPriorities(f.selections.filter((s) => s.priority).map((s) => s.id))
        setConsented(f.consents.filter((c) => !c.endedAt).map((c) => c.dimension))
      },
      () => undefined,
    )
    return () => {
      live = false
    }
  }, [api])

  useEffect(() => {
    document.getElementById(headingId)?.focus()
  }, [step, headingId])

  const groups = useMemo(() => (nodes ? mattersGroups(nodes, topicList ?? null) : topicList ? mattersGroups([], topicList) : []), [nodes, topicList])
  const savedFocus = focusToSave(groups, focus, consented, priorities)
  const create = flow.creator && intro.includes('create_share')
  // Right now counts as a step until What matters is answered (08: 5 steps, or 7 with Create and share); then only if something was chosen.
  const withNow = step === 'intro' || step === 'matters' || savedFocus.length > 0
  const steps: Step[] = ['intro', 'matters', ...(withNow ? (['now'] as Step[]) : []), ...(create ? (['share', 'purpose'] as Step[]) : []), 'people']
  // Step 1 is the name, already done.
  const total = steps.length + 1
  const next = (from: Step): Step => steps[steps.indexOf(from) + 1] ?? 'done'
  const prev = (from: Step): Step | null => steps[steps.indexOf(from) - 1] ?? null

  async function run(work: () => Promise<unknown>, then: () => void) {
    setBusy(true)
    setProblem(null)
    try {
      await work()
      setSaved(true)
      then()
    } catch (e) {
      setProblem(messageFor(e))
    } finally {
      setBusy(false)
    }
  }
  // The profile details: interests (no limit while member_preferences is on), the rest unchanged. Marks setup done.
  const saveDetails = (t: string[]) => api.saveDetails({ identity: initial.identity, bio: initial.bio, followReason: initial.followReason, topics: t })

  async function saveMatters(t: string[], f: string[], c: string[], p: string[]) {
    if (prefs) {
      const toSave = focusToSave(groups, f, c, p)
      for (const g of groups) {
        if (g.consent && c.includes(g.id) && f.some((id) => groupOf(groups, id)?.id === g.id)) await prefs.grantFocusConsent(g.id, g.consent.textId)
      }
      await prefs.setFocusAreas(toSave)
    }
    await saveDetails(t)
  }

  const onContinue = () => {
    if (step === 'intro') return void run(() => (prefs ? prefs.setIntroduction(intro) : Promise.resolve()), () => setStep('matters'))
    if (step === 'matters') return void run(() => saveMatters(topics, focus, consented, priorities), () => setStep(savedFocus.length > 0 ? 'now' : create ? 'share' : 'people'))
    if (step === 'now') return void run(() => (prefs ? prefs.setFocusAreas(savedFocus) : Promise.resolve()), () => setStep(next('now')))
    if (step === 'share')
      return void run(() => (prefs ? prefs.saveCreatorProfile({ subjects: [...(subjects ?? []), ...specialties] }) : Promise.resolve()), () => setStep(next('share')))
    if (step === 'purpose') return void run(() => (prefs && nodes ? prefs.saveCreatorProfile({ purposes: purposesOf(kinds, nodes) }) : Promise.resolve()), () => setStep(next('purpose')))
    if (step === 'people') setStep('done')
  }
  // Skip: nothing from this step is kept; skipping the introduction drops the sharing steps, skipping what matters drops Right now.
  const onSkip = () => {
    if (step === 'intro') return void run(() => (prefs ? prefs.setIntroduction([]) : Promise.resolve()), () => (setIntro([]), setStep('matters')))
    if (step === 'matters') {
      setTopics([])
      setFocus([])
      setPriorities([])
      return void run(() => saveDetails([]), () => setStep(create ? 'share' : 'people'))
    }
    if (step === 'now') {
      setPriorities([])
      return void run(() => (prefs ? prefs.setFocusAreas(focusToSave(groups, focus, consented, [])) : Promise.resolve()), () => setStep(next('now')))
    }
    setStep(next(step))
  }
  // "Skip the questions": straight to the end. Setup is marked done with the interests as they are.
  const onSkipAll = () =>
    void run(
      () => saveDetails(initial.topics),
      () => {
        setSkippedAll(true)
        setStep('done')
      },
    )

  if (step === 'done') return <SetupDone flow={flow} skipped={skippedAll} intro={intro} topics={topics} topicList={topicList ?? null} groups={groups} focus={savedFocus} subjects={subjects ?? []} specialties={specialties} kinds={kinds} nodes={nodes ?? []} onDone={onDone} />

  const n = steps.indexOf(step) + 2
  const label = STEP_LABEL[step]
  const titles: Record<Exclude<Step, 'done'>, [string, string]> = {
    intro: ['What would you like to do on Splitpost?', 'Choose any that fit, or skip. Every account can do all three, whatever you pick.'],
    matters: ['What matters to you?', 'Everyday interests, big things in life, or both. Pick as many as you like.'],
    now: ['What are you interested in right now?', 'Pick up to three to see a little more of for now. Everything else you chose still shows.'],
    share: ['What do you love to share?', 'Pick the subjects you expect to post about. You can still post about anything, any time.'],
    purpose: ['What kind of posts do you like to make?', 'Choose any. Teaching, everyday moments and pure fun are all equally welcome.'],
    people: ['People you might like', `Follow a few to fill your Home.${flow.loyalty ? ' Add your favourites to your Clique later to start earning points.' : ''}`],
  }
  const [title, sub] = titles[step]
  const chosenFocus = savedFocus.map((c) => ({ id: c.id, label: groups.flatMap((g) => g.choices).find((x) => x.id === c.id)?.label ?? c.id }))

  let body: ReactNode = null
  if (step === 'intro') {
    const icons = { learn_explore: BookOpen, connect: Users, create_share: PenLine }
    const withCreate = flow.creator && intro.includes('create_share')
    const count = withCreate ? 7 : 5
    body = (
      <>
        <div className="space-y-2" role="group" aria-labelledby={headingId}>
          {INTRODUCTION.map((t) => {
            const on = intro.includes(t.id)
            const Icon = icons[t.id]
            return (
              <button
                key={t.id}
                type="button"
                aria-pressed={on}
                onClick={() => setIntro(on ? intro.filter((x) => x !== t.id) : [...intro, t.id])}
                className={clsx(
                  'flex min-h-[76px] w-full items-center gap-3 rounded-2xl border px-4 py-3 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-300',
                  on ? 'border-brand-600 bg-brand-50' : 'border-ink-200 bg-white hover:border-ink-300',
                )}
              >
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-brand-50 text-brand-700 ring-1 ring-brand-100">
                  <Icon className="h-5 w-5" aria-hidden="true" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-body font-semibold text-ink-900">{t.name}</span>
                  <span className="block text-meta text-ink-600">{t.blurb}</span>
                </span>
                <span className={clsx('grid h-6 w-6 shrink-0 place-items-center rounded-full border', on ? 'border-brand-700 bg-brand-700 text-white' : 'border-ink-300')}>
                  {on && <Check className="h-4 w-4" aria-hidden="true" />}
                </span>
              </button>
            )
          })}
        </div>
        <p className="text-meta text-ink-600" aria-live="polite" data-testid="intro-length">
          {withCreate ? `Create and share adds two short questions: ${count} steps, ${estimate(count)}.` : `${count} steps, ${estimate(count)}.`} This only shapes your first
          suggestions. Change it any time in Settings.
        </p>
        <button type="button" onClick={onSkipAll} disabled={busy} className="text-sm font-semibold text-ink-600 underline underline-offset-2">
          Skip the questions
        </button>
      </>
    )
  } else if (step === 'matters') {
    body = (
      <>
        <p className="flex items-start gap-2 rounded-2xl bg-ink-100/70 px-4 py-3 text-sm text-ink-700">
          <Lock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            <strong className="text-ink-900">Only you see the life areas you choose.</strong> They shape Discover. Home stays the people you follow, newest first.
          </span>
        </p>
        {nodes === undefined && topicList === undefined && <Spinner label="Loading choices…" />}
        <MattersPicker
          groups={groups}
          topics={topics}
          focus={focus}
          consented={consented}
          onTopics={setTopics}
          onFocus={(f) => {
            setFocus(f)
            setPriorities((p) => p.filter((x) => f.includes(x)))
          }}
          onConsent={(d, on) => setConsented((c) => (on ? [...c, d] : c.filter((x) => x !== d)))}
        />
        <p className="text-meta font-semibold text-ink-700" role="status" data-testid="matters-count">
          {topics.length + focus.length} chosen · no limit
        </p>
      </>
    )
  } else if (step === 'now') {
    body = (
      <>
        <RightNowPicker choices={chosenFocus} value={priorities} onChange={setPriorities} />
        <p className="text-meta text-ink-600">Change these whenever things change. Private to you.</p>
      </>
    )
  } else if (step === 'share') {
    const all = nodes ? subjectChoices(nodes) : []
    const chosen = subjects ?? []
    body = (
      <>
        {topics.length > 0 && (
          <p className="flex items-start gap-2 rounded-2xl bg-brand-50 px-4 py-3 text-sm text-brand-800 ring-1 ring-brand-100">
            <Sparkles className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Started from what matters to you, so you don't pick twice. Adjust if you like.</span>
          </p>
        )}
        <div className="flex flex-wrap gap-2" role="group" aria-labelledby={headingId}>
          {all.map((s) => (
            <PickChip key={s.id} on={chosen.includes(s.id)} onClick={() => setSubjects(chosen.includes(s.id) ? chosen.filter((x) => x !== s.id) : [...chosen, s.id])}>
              {s.label}
            </PickChip>
          ))}
        </div>
        {nodes &&
          chosen.map((s) => {
            const spec = specialtiesOf(nodes, s)
            if (spec.length === 0) return null
            return (
              <fieldset key={s}>
                <legend className="text-sm font-semibold text-ink-900">
                  {all.find((x) => x.id === s)?.label}: any specialties? <span className="font-normal text-ink-600">(optional)</span>
                </legend>
                <div className="mt-2 flex flex-wrap gap-2">
                  {spec.map((t) => (
                    <PickChip key={t.id} on={specialties.includes(t.id)} onClick={() => setSpecialties(specialties.includes(t.id) ? specialties.filter((x) => x !== t.id) : [...specialties, t.id])}>
                      {t.label}
                    </PickChip>
                  ))}
                </div>
              </fieldset>
            )
          })}
      </>
    )
  } else if (step === 'purpose') {
    body = (
      <>
        <div className="space-y-2" role="group" aria-labelledby={headingId}>
          {(nodes ? postKinds(nodes) : []).map((k) => (
            <label key={k.id} className="flex min-h-14 items-start gap-3 rounded-2xl border border-ink-200 bg-white px-4 py-3 text-sm">
              <input
                type="checkbox"
                checked={kinds.includes(k.id)}
                onChange={(e) => setKinds(e.target.checked ? [...kinds, k.id] : kinds.filter((x) => x !== k.id))}
                className="mt-1 h-4 w-4 shrink-0 accent-brand-600"
              />
              <span>
                <span className="block font-semibold text-ink-900">{k.name}</span>
                <span className="block text-meta text-ink-600">{k.blurb}</span>
              </span>
            </label>
          ))}
        </div>
        <p className="flex items-start gap-2 rounded-2xl bg-ink-100/70 px-4 py-3 text-sm text-ink-700">
          <Clock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>That's all for now. Your background, experience and what you hope people take away can be added later from your profile, only if you want to.</span>
        </p>
      </>
    )
  } else {
    body = (
      <>
        <OfficialFollowCard />
        <InviterCard />
        <SuggestedPeople heading={null} emptyText="No suggestions yet. As more members join, people who share your interests will appear here." />
        <p className="text-meta text-ink-600">Suggested from what they post and share. What matters to you is never shown to them.</p>
      </>
    )
  }

  // Entering What you love to share: start from what matters (only standard subjects are pre-ticked).
  const goNext = () => {
    if (step === 'matters' && subjects === null && nodes) setSubjects(prefilledSubjects(nodes, topics))
    onContinue()
  }
  const back = prev(step)

  return (
    <main id="main" className="px-4 py-8 sm:py-14" data-testid="preferences-setup" data-step={step}>
      <div className="mx-auto max-w-md space-y-5">
        <div className="flex min-h-6 items-center justify-end">
          {saved && (
            <span role="status" className="inline-flex items-center gap-1 text-meta font-semibold text-success">
              <Check className="h-4 w-4" aria-hidden="true" /> Progress saved
            </span>
          )}
        </div>
        <SetupProgress step={n} total={total} label={label} note={`${estimate(total)} in total`} />
        <Card className="space-y-5 p-5 sm:p-6">
          {step === 'intro' && <ValueProposition />}
          <div>
            <h1 id={headingId} tabIndex={-1} className="font-display text-2xl font-extrabold text-ink-900 outline-none">
              {title}
              {OPTIONAL.includes(step) && <span className="ml-2 inline-block rounded-full bg-ink-100 px-2 py-0.5 align-middle font-sans text-micro font-bold text-ink-700">Optional</span>}
            </h1>
            <p className="mt-2 text-body text-ink-600">{sub}</p>
          </div>
          {body}
          {problem && <Message tone="error">{problem}</Message>}
          <div className="flex flex-wrap items-center justify-between gap-3">
            {back ? (
              <button type="button" disabled={busy} onClick={() => setStep(back)} className={buttonClass('secondary')}>
                Back
              </button>
            ) : (
              <span />
            )}
            <div className="flex items-center gap-4">
              <button type="button" onClick={onSkip} disabled={busy} className="text-sm font-semibold text-ink-600 underline underline-offset-2" aria-label={`Skip: ${label}`}>
                Skip
              </button>
              <button type="button" disabled={busy} onClick={goNext} className={buttonClass('primary')}>
                {busy ? 'Saving…' : 'Continue'}
              </button>
            </div>
          </div>
        </Card>
        {(step === 'intro' || step === 'matters') && <OfficialFollowNotice />}
      </div>
    </main>
  )
}

/** You're all set (00o08), or You're in (00o09) when every question was skipped. */
function SetupDone({
  flow,
  skipped,
  intro,
  topics,
  topicList,
  groups,
  focus,
  subjects,
  specialties,
  kinds,
  nodes,
  onDone,
}: {
  flow: PreferencesFlow
  skipped: boolean
  intro: IntroductionChoice[]
  topics: string[]
  topicList: Topic[] | null
  groups: MattersGroup[]
  focus: Array<{ id: string; priority: boolean }>
  subjects: string[]
  specialties: string[]
  kinds: string[]
  nodes: TaxonomyNode[]
  onDone: () => void
}) {
  const headingId = useId()
  useEffect(() => {
    document.getElementById(headingId)?.focus()
  }, [headingId])
  const nothing = skipped || (intro.length === 0 && topics.length === 0 && focus.length === 0)
  const create = flow.creator && intro.includes('create_share')
  const label = (id: string) =>
    topicList?.find((t) => t.slug === id)?.label ?? groups.flatMap((g) => g.choices).find((c) => c.id === id)?.label ?? nodes.find((x) => x.id === id)?.memberLabel ?? nodes.find((x) => x.id === id)?.label ?? id
  const chips = (ids: string[]) => (
    <ul className="mt-1.5 flex flex-wrap gap-1.5">
      {ids.map((id) => (
        <li key={id} className="rounded-full bg-ink-100/70 px-2.5 py-0.5 text-meta font-semibold text-ink-700">
          {label(id)}
        </li>
      ))}
    </ul>
  )
  const section = (title: string, inner: ReactNode, only?: boolean) => (
    <div className="border-t border-hairline py-2.5">
      <p className="flex items-center gap-1 text-meta font-bold text-ink-700">
        {title}
        {only && (
          <>
            <Lock className="h-3.5 w-3.5" aria-hidden="true" /> only you
          </>
        )}
      </p>
      {inner}
    </div>
  )
  const none = <p className="mt-1 text-meta text-ink-600">Skipped</p>
  const lifeAreas = focus.map((f) => f.id)
  return (
    <main id="main" className="px-4 py-8 sm:py-14" data-testid="preferences-setup" data-step="done">
      <div className="mx-auto max-w-md space-y-5">
        <Card className="p-5 sm:p-6">
          <h1 id={headingId} tabIndex={-1} className="font-display text-title-lg font-extrabold leading-tight text-ink-900 outline-none">
            {nothing ? "You're in" : "You're all set"}
          </h1>
          <p className="mt-1.5 text-body text-ink-600">
            {nothing
              ? "You skipped the questions. That's completely fine: Discover starts with a varied mix of people and posts."
              : "Here's what we set up. Change any of it in Settings, any time."}
          </p>
          {!nothing && (
            <div className="mt-3">
              {section(
                "You'd like to",
                intro.length ? (
                  <ul className="mt-1.5 flex flex-wrap gap-1.5">
                    {INTRODUCTION.filter((t) => intro.includes(t.id)).map((t) => (
                      <li key={t.id} className="rounded-full bg-brand-50 px-2.5 py-0.5 text-meta font-semibold text-brand-800 ring-1 ring-brand-100">
                        {t.name}
                      </li>
                    ))}
                  </ul>
                ) : (
                  none
                ),
              )}
              {topics.length > 0 && section('Your interests (shown on your profile)', chips(topics))}
              {section('What matters to you', lifeAreas.length ? chips(lifeAreas) : topics.length ? <p className="mt-1 text-meta text-ink-600">Your interests above</p> : none, true)}
              {focus.some((f) => f.priority) && section('Right now', chips(focus.filter((f) => f.priority).map((f) => f.id)), true)}
              {create && section('What you love to share', subjects.length + specialties.length ? chips([...subjects, ...specialties]) : none)}
              {create &&
                section(
                  'Kind of posts',
                  kinds.length ? (
                    <ul className="mt-1.5 flex flex-wrap gap-1.5">
                      {postKinds(nodes)
                        .filter((k) => kinds.includes(k.id))
                        .map((k) => (
                          <li key={k.id} className="rounded-full bg-ink-100/70 px-2.5 py-0.5 text-meta font-semibold text-ink-700">
                            {k.name}
                          </li>
                        ))}
                    </ul>
                  ) : (
                    none
                  ),
                )}
            </div>
          )}
          {create && (
            <p className="mt-2 flex items-start gap-2 rounded-2xl bg-ink-100/70 px-4 py-3 text-sm text-ink-700">
              <Clock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                <strong className="text-ink-900">Later, only if you want:</strong> your background, experience and what you hope people take away. We'll offer this
                once, after you've posted a few times.
              </span>
            </p>
          )}
          {nothing && (
            <p className="mt-2 text-meta text-ink-700">
              Add what matters to you whenever you like in{' '}
              <Link to="/app/settings/discover" onClick={onDone} className="font-semibold text-brand-700 underline underline-offset-2">
                Settings › Make Splitpost yours
              </Link>
              .
            </p>
          )}
          {nothing && (
            <div className="mt-3">
              <OfficialFollowCard />
            </div>
          )}
          {flow.loyalty && (
            <div className="mt-4 border-t border-hairline pt-3" data-testid="setup-points">
              <p className="text-body font-semibold text-ink-900">Earn points by keeping up with your Clique.</p>
              <ol className="mt-2 space-y-1.5 text-sm text-ink-700">
                <li>
                  <strong className="text-ink-900">Choose your favourites.</strong> Add the creators you love to your Clique.
                </li>
                <li>
                  <strong className="text-ink-900">Collect points.</strong> Earn points when you enjoy new posts from your Clique. Every new post counts, however
                  many you enjoy.
                </li>
                <li>
                  <strong className="text-ink-900">Unlock more.</strong> Stay connected with a creator to unlock a Points boost: a weekly bonus for each creator you keep up
                  with.
                </li>
              </ol>
              <p className="mt-2 text-meta text-ink-600">Pilot points are simulated. They have no current monetary value and can't be redeemed.</p>
            </div>
          )}
          <button type="button" onClick={onDone} className={`${buttonClass('primary')} mt-4 w-full`}>
            Go to Home
          </button>
          <p className="mt-2 text-center text-meta font-semibold text-brand-700">Don't just post. Get your split.</p>
        </Card>
      </div>
    </main>
  )
}
