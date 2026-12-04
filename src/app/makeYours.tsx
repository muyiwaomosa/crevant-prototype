import clsx from 'clsx'
import { useEffect, useId, useMemo, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { FileText, Lock, Pencil, Plus, Star, Trash2, X } from 'lucide-react'
import { Card, PageHeader, Sheet, buttonClass } from '../components/ui'
import { Message, Spinner } from '../public/auth/AuthUi'
import type { MyDetails } from './api'
import type { IntroductionChoice, MyFocus } from './api/focus'
import type { CreatorProfile } from './api/creatorProfile'
import { DESCRIPTION_MAX } from './api/creatorProfile'
import type { ObservedSummary } from './api/memberPreferences'
import type { ObservedSummaryConsent, ObservedSummaryScope } from './api/preferences'
import type { TaxonomyNode } from './api/taxonomy'
import { useAppApi } from './AppApiContext'
import { ErrorNote, useLoad } from './components'
import { useFeaturesState } from './onboarding'
import { ShortText, useTopics } from './profileDetails'
import { MattersPicker, PickChip, RightNowPicker, usePreferenceTaxonomy } from './memberSetup'
import {
  EVERYDAY_GROUP,
  INTRODUCTION,
  LATER_PROMPT_AFTER_POSTS,
  MAX_PRIORITIES,
  OBSERVED_WORDING,
  POST_KINDS,
  backgroundChoices,
  focusToSave,
  groupOf,
  kindsOf,
  mattersGroups,
  outcomeChoices,
  postKinds,
  preferencesFlowFor,
  purposesOf,
  specialtiesOf,
  subjectChoices,
  type MattersGroup,
  type PreferencesFlow,
} from './preferencesModel'

/**
 * The 08-UX-PREVIEWS revision 3 settings, shown only while their switches
 * are on: Settings › Make Splitpost yours (screen 03, in place of "Discover
 * and interests"), Settings › What you share (13a) with the summary from
 * your posts (13b review and opt in, 13c withdraw), the later background
 * prompt on your own profile (00o10), and what a creator chose to show on
 * their profile (08b, top). Members can view, change, pause and clear
 * everything here.
 */

/** Which parts of the 08 settings are on: undefined while loading, null for the earlier screens. */
export function usePreferencesFlow(): PreferencesFlow | null | undefined {
  const api = useAppApi()
  const features = useFeaturesState()
  if (features === undefined) return undefined
  return preferencesFlowFor(features, api.memberPreferences)
}

function Section({ id, title, badge, children, testId }: { id: string; title: string; badge?: ReactNode; children: ReactNode; testId?: string }) {
  return (
    <section aria-labelledby={id} data-testid={testId}>
      <Card className="mt-4 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id={id} className="font-display text-lg font-bold text-ink-900">
            {title}
          </h2>
          {badge}
        </div>
        {children}
      </Card>
    </section>
  )
}

const OnlyYou = ({ label = 'Only you' }: { label?: string }) => (
  <span className="inline-flex items-center gap-1 rounded-full bg-ink-100 px-2 py-0.5 text-micro font-bold text-ink-700">
    <Lock className="h-3 w-3" aria-hidden="true" /> {label}
  </span>
)

const ChipList = ({ items, label }: { items: string[]; label: string }) => (
  <ul className="mt-3 flex flex-wrap gap-1.5" aria-label={label}>
    {items.map((t) => (
      <li key={t} className="rounded-full bg-brand-50 px-3 py-1 text-meta font-semibold text-brand-800 ring-1 ring-brand-100">
        {t}
      </li>
    ))}
  </ul>
)

/** A switch (a checkbox with role switch), as Discover settings draws it. */
function SwitchRow({ label, detail, checked, disabled, onChange, testId }: { label: string; detail: ReactNode; checked: boolean; disabled?: boolean; onChange: (v: boolean) => void; testId?: string }) {
  const id = useId()
  return (
    <div className="mt-4">
      <label htmlFor={id} className="flex items-start gap-3 text-body font-semibold text-ink-900">
        <input id={id} type="checkbox" role="switch" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} className="mt-1 h-4 w-4 shrink-0 accent-brand-600" data-testid={testId} />
        <span>{label}</span>
      </label>
      <p className="mt-1 pl-7 text-meta leading-relaxed text-ink-600">{detail}</p>
    </div>
  )
}

// ---------------------------------------------------------------------------
// 03. Settings › Make Splitpost yours.

export function MakeSplitpostYoursPage({ flow, activity }: { flow: PreferencesFlow; activity: ReactNode }) {
  const api = useAppApi()
  const prefs = api.memberPreferences!
  const nodes = usePreferenceTaxonomy(true)
  const { topics: topicList } = useTopics()
  const [focus, setFocus] = useState<MyFocus | null | undefined>(undefined)
  const [details, setDetails] = useState<MyDetails | null | undefined>(undefined)
  const [error, setError] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)
  const [editing, setEditing] = useState(false)
  const [adding, setAdding] = useState(false)
  const [confirmClear, setConfirmClear] = useState(false)
  const [cleared, setCleared] = useState(false)
  useEffect(() => {
    let live = true
    api.memberPreferences!.myFocus().then(
      (f) => live && setFocus(f),
      (e) => live && (setError(e), setFocus(null)),
    )
    api.myDetails().then(
      (d) => live && setDetails(d),
      () => live && setDetails(null),
    )
    return () => {
      live = false
    }
  }, [api])
  const groups = useMemo(() => (nodes ? mattersGroups(nodes, topicList ?? null) : []), [nodes, topicList])

  async function save(work: () => Promise<MyFocus | null | void>) {
    setBusy(true)
    setError(null)
    try {
      const f = await work()
      if (f) setFocus(f)
      return true
    } catch (e) {
      setError(e)
      return false
    } finally {
      setBusy(false)
    }
  }

  if (focus === undefined || nodes === undefined)
    return (
      <>
        <PageHeader title="Make Splitpost yours" subtitle="What Discover starts from. Home always stays the people you follow, newest first." />
        <Spinner label="Loading your choices…" />
      </>
    )
  const selections = focus?.selections ?? []
  const label = (id: string) => selections.find((s) => s.id === id)?.label ?? groups.flatMap((g) => g.choices).find((c) => c.id === id)?.label ?? id
  const priorities = selections.filter((s) => s.priority).map((s) => s.id)
  const setPriorities = (p: string[]) =>
    save(() => prefs.setFocusAreas(selections.map((s) => ({ id: s.id, priority: p.includes(s.id) }))))
  const intro = focus?.introduction ?? []
  const paused = focus?.personalisationPaused ?? false

  return (
    <>
      <PageHeader title="Make Splitpost yours" subtitle="What Discover starts from. Home always stays the people you follow, newest first." />
      {error !== null && <ErrorNote error={error} />}
      {cleared && <Message tone="success">Cleared. Discover shows a varied mix of people and posts.</Message>}

      <Section id="yours-matters" title="What matters to you" badge={<OnlyYou />} testId="yours-matters">
        {editing && details !== undefined ? (
          <MattersEditor
            groups={groups}
            focus={focus}
            details={details}
            onCancel={() => setEditing(false)}
            onSaved={(f, d) => {
              if (f) setFocus(f)
              if (d) setDetails(d)
              setEditing(false)
              setCleared(false)
            }}
          />
        ) : (
          <>
            <p className="mt-1 text-meta text-ink-600">{selections.length} chosen. Add as many as you like.</p>
            {selections.length > 0 ? (
              <ChipList items={selections.map((s) => s.label ?? label(s.id))} label="What matters to you" />
            ) : (
              <Message tone="info">Nothing chosen. Discover shows a varied mix of people and posts.</Message>
            )}
            {details && details.topics.length > 0 && (
              <p className="mt-3 text-meta text-ink-600">
                Your interests (shown on your profile): {details.topics.map((t) => topicList?.find((x) => x.slug === t)?.label ?? t).join(', ')}
              </p>
            )}
            <button type="button" className={`${buttonClass('secondary', 'sm')} mt-4`} onClick={() => setEditing(true)} data-testid="yours-matters-edit">
              <Pencil className="h-4 w-4" aria-hidden="true" /> Edit
            </button>
          </>
        )}
      </Section>

      <Section id="yours-now" title="Right now" badge={<span className="rounded-full bg-ink-100 px-2 py-0.5 text-micro font-bold text-ink-700">Up to 3 · optional</span>} testId="yours-now">
        <p className="mt-1 text-meta text-ink-600">What you're most interested in at the moment. Discover shows a little more of these. Nothing else is hidden.</p>
        {priorities.length > 0 ? (
          <ul className="mt-2 divide-y divide-ink-100" aria-label="Right now">
            {priorities.map((id) => (
              <li key={id} className="flex min-h-12 items-center gap-3">
                <Star className="h-4 w-4 shrink-0 fill-current text-spark-600" aria-hidden="true" />
                <span className="min-w-0 flex-1 text-body font-semibold text-ink-900">{label(id)}</span>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void setPriorities(priorities.filter((x) => x !== id))}
                  className="grid h-10 w-10 place-items-center rounded-full text-ink-500 hover:bg-ink-100"
                  aria-label={`Remove ${label(id)} from right now`}
                >
                  <X className="h-5 w-5" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-2 text-meta text-ink-600">None right now.</p>
        )}
        {adding ? (
          <div className="mt-3">
            {selections.length === 0 ? (
              <p className="text-meta text-ink-600">Choose what matters to you first.</p>
            ) : (
              <RightNowPicker choices={selections.map((s) => ({ id: s.id, label: s.label ?? label(s.id) }))} value={priorities} onChange={(p) => void setPriorities(p)} />
            )}
            <button type="button" className={`${buttonClass('secondary', 'sm')} mt-3`} onClick={() => setAdding(false)}>
              Done
            </button>
          </div>
        ) : (
          priorities.length < MAX_PRIORITIES && (
            <button type="button" className={`${buttonClass('ghost', 'sm')} mt-2`} onClick={() => setAdding(true)} data-testid="yours-now-add">
              <Plus className="h-4 w-4" aria-hidden="true" /> Add
            </button>
          )
        )}
      </Section>

      <Section id="yours-intro" title="What you'd like to do here" testId="yours-intro">
        <p className="mt-1 text-meta text-ink-600">Shapes your first suggestions only. Every account can do all three.</p>
        <div className="mt-3 flex flex-wrap gap-2">
          {INTRODUCTION.map((t) => {
            const on = intro.includes(t.id)
            return (
              <PickChip key={t.id} on={on} disabled={busy} onClick={() => void save(() => prefs.setIntroduction(on ? intro.filter((x) => x !== t.id) : ([...intro, t.id] as IntroductionChoice[])))}>
                {t.name}
              </PickChip>
            )
          })}
        </div>
      </Section>

      <Section id="yours-use" title="Use these in Discover" testId="yours-use">
        <SwitchRow
          label="Use what matters to you in Discover"
          checked={!paused}
          disabled={busy}
          onChange={(on) => void save(() => prefs.setFocusPaused(!on))}
          testId="yours-use-switch"
          detail={paused ? 'Paused. Discover shows a varied mix. Your choices are kept until you clear them.' : 'On. Turn off to pause without deleting anything.'}
        />
      </Section>

      {activity}

      <Section id="yours-about" title="About you" testId="yours-about">
        <p className="mt-1 text-meta text-ink-600">Your picture, bio, interests and why people should follow you are on your profile.</p>
        <Link to="/app/profile?edit=1" className={`${buttonClass('secondary', 'sm')} mt-3`} data-testid="discover-settings-edit-interests">
          Edit your profile
        </Link>
        {flow.creator && (
          <p className="mt-3 text-meta text-ink-600">
            What you post about is in{' '}
            <Link to="/app/settings/sharing" className="font-semibold text-brand-700 underline underline-offset-2">
              What you share
            </Link>
            .
          </p>
        )}
      </Section>

      <Section id="yours-clear" title="Clear all" testId="yours-clear">
        {confirmClear ? (
          <div role="group" aria-label="Confirm clear" className="mt-3 rounded-card bg-danger-tint p-4 ring-1 ring-danger/30">
            <p className="text-body text-ink-900">
              Clear what matters to you, your current priorities and every consent you gave for them? Who you follow stays. This can't be undone.
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                className={buttonClass('danger', 'sm')}
                disabled={busy}
                onClick={() =>
                  void save(() => prefs.clearMyFocus()).then((ok) => {
                    if (!ok) return
                    setConfirmClear(false)
                    setCleared(true)
                  })
                }
              >
                Clear all
              </button>
              <button type="button" className={buttonClass('secondary', 'sm')} onClick={() => setConfirmClear(false)}>
                Cancel
              </button>
            </div>
          </div>
        ) : (
          <>
            <p className="mt-1 text-meta text-ink-600">Removes what matters to you, your priorities and the reasons Discover keeps for them.</p>
            <button type="button" className={`${buttonClass('secondary', 'sm')} mt-3 text-danger`} onClick={() => setConfirmClear(true)} data-testid="yours-clear-ask">
              <Trash2 className="h-4 w-4" aria-hidden="true" /> Clear all
            </button>
          </>
        )}
      </Section>

      <Card className="mt-4 p-5">
        <p className="text-body font-semibold text-ink-900">Private to you</p>
        <p className="mt-1 text-meta text-ink-600">
          What matters to you, your current priorities and the reasons behind suggestions are never shown on your profile, to creators or to advertisers.
          Relationships, money, health and faith choices need your consent first, and you can withdraw it here at any time.
        </p>
      </Card>
    </>
  )
}

/** Editing What matters: interests (with the profile details) and life areas with their consents. Unticking a consent withdraws it. */
function MattersEditor({
  groups,
  focus,
  details,
  onCancel,
  onSaved,
}: {
  groups: MattersGroup[]
  focus: MyFocus | null
  details: MyDetails | null
  onCancel: () => void
  onSaved: (f: MyFocus | null, d: MyDetails | null) => void
}) {
  const api = useAppApi()
  const prefs = api.memberPreferences!
  const was = (focus?.consents ?? []).filter((c) => !c.endedAt).map((c) => c.dimension)
  const [topics, setTopics] = useState<string[]>(details?.topics ?? [])
  const [chosen, setChosen] = useState<string[]>((focus?.selections ?? []).map((s) => s.id))
  const [consented, setConsented] = useState<string[]>(was)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const priorities = (focus?.selections ?? []).filter((s) => s.priority).map((s) => s.id)
  const shown = groups.filter((g) => g.id !== EVERYDAY_GROUP || details)
  async function submit() {
    setBusy(true)
    setError(null)
    try {
      let f: MyFocus | null = focus
      for (const d of was) if (!consented.includes(d)) f = (await prefs.withdrawFocusConsent(d)) ?? f
      for (const g of groups) {
        if (g.consent && consented.includes(g.id) && !was.includes(g.id) && chosen.some((id) => groupOf(groups, id)?.id === g.id))
          f = await prefs.grantFocusConsent(g.id, g.consent.textId)
      }
      const keep = consented.filter((d) => was.includes(d) || chosen.some((id) => groupOf(groups, id)?.id === d))
      f = await prefs.setFocusAreas(focusToSave(groups, chosen, keep, priorities))
      let d = details
      if (details && (topics.length !== details.topics.length || topics.some((t) => !details.topics.includes(t)))) {
        await api.saveDetails({ identity: details.identity, bio: details.bio, followReason: details.followReason, topics })
        d = { ...details, topics }
      }
      onSaved(f, d)
    } catch (e) {
      setError(e)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="mt-3">
      <MattersPicker
        groups={shown}
        topics={topics}
        focus={chosen}
        consented={consented}
        onTopics={setTopics}
        onFocus={setChosen}
        onConsent={(d, on) => setConsented((c) => (on ? [...c, d] : c.filter((x) => x !== d)))}
      />
      {was.some((d) => !consented.includes(d)) && (
        <p className="mt-3 text-meta text-ink-700" role="status">
          Saving withdraws your consent for that area and deletes your choices in it.
        </p>
      )}
      {error !== null && <ErrorNote error={error} />}
      <div className="mt-4 flex flex-wrap gap-2">
        <button type="button" className={buttonClass('primary', 'sm')} disabled={busy} onClick={() => void submit()} data-testid="yours-matters-save">
          {busy ? 'Saving…' : 'Save'}
        </button>
        <button type="button" className={buttonClass('secondary', 'sm')} disabled={busy} onClick={onCancel}>
          Cancel
        </button>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// 13a. Settings › What you share, with 13b and 13c.

export function WhatYouSharePage() {
  const api = useAppApi()
  const flow = usePreferencesFlow()
  const prefs = api.memberPreferences
  const nodes = usePreferenceTaxonomy(!!flow?.creator)
  const [profile, setProfile] = useState<CreatorProfile | null | undefined>(undefined)
  const [consent, setConsent] = useState<ObservedSummaryConsent | null | undefined>(undefined)
  const [error, setError] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)
  const [editSubjects, setEditSubjects] = useState(false)
  const [editOutcomes, setEditOutcomes] = useState(false)
  const [sheet, setSheet] = useState(false)
  const [confirmClear, setConfirmClear] = useState(false)
  useEffect(() => {
    const prefs = api.memberPreferences
    if (!flow?.creator || !prefs) return
    let live = true
    prefs.myCreatorProfile().then(
      (p) => live && setProfile(p),
      (e) => live && (setError(e), setProfile(null)),
    )
    prefs.observedConsent().then(
      (c) => live && setConsent(c),
      () => live && setConsent(null),
    )
    return () => {
      live = false
    }
  }, [flow?.creator, api])

  if (flow === undefined) return <Spinner label="Loading…" />
  if (!flow?.creator || !prefs)
    return (
      <>
        <PageHeader title="What you share" />
        <Message tone="info">This isn't available yet.</Message>
      </>
    )
  if (profile === undefined || nodes === undefined) return <Spinner label="Loading what you share…" />
  const p = profile
  const n = nodes ?? []
  const lab = (id: string, fallback?: string | null) => n.find((x) => x.id === id)?.memberLabel ?? n.find((x) => x.id === id)?.label ?? fallback ?? id
  async function save(changes: Parameters<NonNullable<typeof prefs>['saveCreatorProfile']>[0]) {
    setBusy(true)
    setError(null)
    try {
      setProfile(await prefs!.saveCreatorProfile(changes))
      return true
    } catch (e) {
      setError(e)
      return false
    } finally {
      setBusy(false)
    }
  }
  const subjectIds = (p?.subjects ?? []).map((s) => s.id)
  const purposeIds = (p?.purposes ?? []).map((x) => x.id)
  const kinds = kindsOf(purposeIds)
  const vis = p?.visibility ?? { purposes: false, subjects: false, outcomes: false, description: false }
  const mainSubjects = (p?.subjects ?? []).filter((s) => s.kind === 'interest')
  const specialtyLabels = (p?.subjects ?? []).filter((s) => s.kind === 'topic').map((s) => s.label ?? lab(s.id))
  const kindNames = postKinds(n).filter((k) => kinds.includes(k.id)).map((k) => k.name)
  const summaryOn = !!consent && (consent.recommendationSignal || consent.publicDisplay)

  return (
    <>
      <PageHeader title="What you share" subtitle="Helps people who'd enjoy your posts find you. It never limits what you can post." />
      {error !== null && <ErrorNote error={error} />}
      {!p?.available && <Message tone="info">This isn't available right now.</Message>}

      <Section id="share-subjects" title="Subjects" testId="share-subjects">
        {editSubjects ? (
          <SubjectsEditor nodes={n} value={subjectIds} busy={busy} onCancel={() => setEditSubjects(false)} onSave={(ids) => void save({ subjects: ids }).then((ok) => ok && setEditSubjects(false))} />
        ) : (
          <>
            {mainSubjects.length > 0 ? <ChipList items={mainSubjects.map((s) => s.label ?? lab(s.id))} label="Subjects" /> : <p className="mt-2 text-meta text-ink-600">None chosen yet.</p>}
            {specialtyLabels.length > 0 && <p className="mt-2 text-meta text-ink-600">Specialties: {specialtyLabels.join(', ')}</p>}
            <button type="button" className={`${buttonClass('secondary', 'sm')} mt-3`} onClick={() => setEditSubjects(true)} data-testid="share-subjects-edit">
              <Pencil className="h-4 w-4" aria-hidden="true" /> Edit
            </button>
          </>
        )}
        <SwitchRow
          label="Show on my profile"
          checked={vis.subjects}
          disabled={busy}
          onChange={(on) => void save({ visibility: { subjects: on } })}
          testId="share-subjects-show"
          detail={
            vis.subjects
              ? `On. Your profile shows "Shares about: ${mainSubjects.map((s) => s.label ?? lab(s.id)).join(', ') || 'nothing yet'}".`
              : 'Off. Private: only used to suggest your posts.'
          }
        />
      </Section>

      <Section id="share-kinds" title="Kind of posts" testId="share-kinds">
        <div className="mt-3 flex flex-wrap gap-2">
          {postKinds(n).map((k) => {
            const on = kinds.includes(k.id)
            return (
              <PickChip key={k.id} on={on} disabled={busy} onClick={() => void save({ purposes: purposesOf(on ? kinds.filter((x) => x !== k.id) : [...kinds, k.id], n) })}>
                {k.name}
              </PickChip>
            )
          })}
        </div>
        <SwitchRow
          label="Show on my profile"
          checked={vis.purposes}
          disabled={busy}
          onChange={(on) => void save({ visibility: { purposes: on } })}
          testId="share-kinds-show"
          detail={vis.purposes ? `On. Your profile shows "Posts to: ${kindNames.join(', ') || 'nothing yet'}".` : 'Off. Private: only used to suggest your posts.'}
        />
      </Section>

      <BackgroundSection nodes={n} profile={p} busy={busy} onSave={save} />

      <Section id="share-outcomes" title="What you hope people take away" badge={<OnlyYou label="Private · optional" />} testId="share-outcomes">
        {editOutcomes ? (
          <OutcomesEditor nodes={n} value={(p?.outcomes ?? []).map((o) => o.id)} busy={busy} onCancel={() => setEditOutcomes(false)} onSave={(ids) => void save({ outcomes: ids }).then((ok) => ok && setEditOutcomes(false))} />
        ) : (
          <>
            {(p?.outcomes ?? []).length > 0 ? <ChipList items={(p?.outcomes ?? []).map((o) => o.label ?? lab(o.id))} label="What you hope people take away" /> : <p className="mt-2 text-meta text-ink-600">None chosen.</p>}
            <button type="button" className={`${buttonClass('secondary', 'sm')} mt-3`} onClick={() => setEditOutcomes(true)}>
              <Pencil className="h-4 w-4" aria-hidden="true" /> Edit
            </button>
          </>
        )}
      </Section>

      {consent && (flow.observedSummary || summaryOn) && (
        <Section
          id="share-summary"
          title="Summary from your posts"
          testId="share-summary"
          badge={
            <span className={clsx('rounded-full px-2 py-0.5 text-micro font-bold', summaryOn ? 'bg-success-tint text-success' : 'bg-ink-100 text-ink-700')}>{summaryOn ? 'On' : 'Off'}</span>
          }
        >
          <p className="mt-1 text-meta text-ink-600">
            An automated summary of what your public posts are about.{' '}
            {summaryOn
              ? `Used ${[consent.recommendationSignal && 'to suggest you to people', consent.publicDisplay && 'on your profile'].filter(Boolean).join(' and ')}.`
              : 'Not used until you review it and say yes.'}
          </p>
          <button type="button" className={`${buttonClass(summaryOn ? 'secondary' : 'primary', 'sm')} mt-3`} onClick={() => setSheet(true)} data-testid="share-summary-open">
            <FileText className="h-4 w-4" aria-hidden="true" /> {summaryOn ? 'Review or withdraw' : 'Review summary'}
          </button>
        </Section>
      )}

      <Card className="mt-4 p-5" data-testid="share-clear">
        {confirmClear ? (
          <div role="group" aria-label="Confirm clear">
            <p className="text-body text-ink-900">Clear everything on this page? Your posts and followers are not affected.</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                className={buttonClass('danger', 'sm')}
                disabled={busy}
                onClick={async () => {
                  setBusy(true)
                  try {
                    const c = await prefs.clearCreatorProfile()
                    if (c) setProfile(c)
                    setConfirmClear(false)
                  } catch (e) {
                    setError(e)
                  } finally {
                    setBusy(false)
                  }
                }}
              >
                Clear everything
              </button>
              <button type="button" className={buttonClass('secondary', 'sm')} onClick={() => setConfirmClear(false)}>
                Cancel
              </button>
            </div>
          </div>
        ) : (
          <>
            <button type="button" className={buttonClass('secondary', 'sm')} onClick={() => setConfirmClear(true)}>
              Clear everything on this page
            </button>
            <p className="mt-2 text-meta text-ink-600">Your posts and followers are not affected.</p>
          </>
        )}
      </Card>
      <p className="mt-4 text-meta text-ink-600">Your own choices always come first. Nothing automated replaces what you tell us.</p>
      {consent && <SummarySheet open={sheet} onClose={() => setSheet(false)} consent={consent} available={flow.observedSummary} onChange={setConsent} />}
    </>
  )
}

function SubjectsEditor({ nodes, value, busy, onSave, onCancel }: { nodes: TaxonomyNode[]; value: string[]; busy: boolean; onSave: (ids: string[]) => void; onCancel: () => void }) {
  const [chosen, setChosen] = useState(value)
  const all = subjectChoices(nodes)
  const toggle = (id: string) => setChosen((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id]))
  return (
    <div className="mt-3">
      <div className="flex flex-wrap gap-2" role="group" aria-label="Subjects">
        {all.map((s) => (
          <PickChip key={s.id} on={chosen.includes(s.id)} onClick={() => toggle(s.id)}>
            {s.label}
          </PickChip>
        ))}
      </div>
      {all
        .filter((s) => chosen.includes(s.id))
        .map((s) => {
          const spec = specialtiesOf(nodes, s.id)
          if (spec.length === 0) return null
          return (
            <fieldset key={s.id} className="mt-4">
              <legend className="text-sm font-semibold text-ink-900">
                {s.label}: any specialties? <span className="font-normal text-ink-600">(optional)</span>
              </legend>
              <div className="mt-2 flex flex-wrap gap-2">
                {spec.map((t) => (
                  <PickChip key={t.id} on={chosen.includes(t.id)} onClick={() => toggle(t.id)}>
                    {t.label}
                  </PickChip>
                ))}
              </div>
            </fieldset>
          )
        })}
      <div className="mt-4 flex flex-wrap gap-2">
        {/* Specialties of a subject no longer chosen are dropped. */}
        <button
          type="button"
          className={buttonClass('primary', 'sm')}
          disabled={busy}
          onClick={() => onSave(chosen.filter((id) => all.some((s) => s.id === id) || chosen.includes(nodes.find((x) => x.id === id)?.parent ?? '')))}
          data-testid="share-subjects-save"
        >
          {busy ? 'Saving…' : 'Save'}
        </button>
        <button type="button" className={buttonClass('secondary', 'sm')} disabled={busy} onClick={onCancel}>
          Cancel
        </button>
      </div>
    </div>
  )
}

function OutcomesEditor({ nodes, value, busy, onSave, onCancel }: { nodes: TaxonomyNode[]; value: string[]; busy: boolean; onSave: (ids: string[]) => void; onCancel: () => void }) {
  const [chosen, setChosen] = useState(value)
  return (
    <div className="mt-3">
      <div className="flex flex-wrap gap-2" role="group" aria-label="What you hope people take away">
        {outcomeChoices(nodes).map((o) => (
          <PickChip key={o.id} on={chosen.includes(o.id)} onClick={() => setChosen((c) => (c.includes(o.id) ? c.filter((x) => x !== o.id) : [...c, o.id]))}>
            {o.label}
          </PickChip>
        ))}
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        <button type="button" className={buttonClass('primary', 'sm')} disabled={busy} onClick={() => onSave(chosen)}>
          {busy ? 'Saving…' : 'Save'}
        </button>
        <button type="button" className={buttonClass('secondary', 'sm')} disabled={busy} onClick={onCancel}>
          Cancel
        </button>
      </div>
    </div>
  )
}

/** Background and experience: always private for now (P16, P17), self-described and never verified. */
function BackgroundSection({
  nodes,
  profile,
  busy,
  onSave,
}: {
  nodes: TaxonomyNode[]
  profile: CreatorProfile | null
  busy: boolean
  onSave: (c: { background?: Array<{ type: string }>; description?: string | null }) => Promise<boolean>
}) {
  const stored = (profile?.background ?? []).filter((b) => !b.subject)
  const [types, setTypes] = useState<string[]>(stored.map((b) => b.type))
  const [desc, setDesc] = useState(profile?.description ?? '')
  const [saved, setSaved] = useState(false)
  const used = [...desc.trim()].length
  // Items stored with a subject (not offered here) are kept as they are.
  const withSubject = (profile?.background ?? []).filter((b) => b.subject)
  return (
    <Section id="share-background" title="Background and experience" badge={<OnlyYou label="Private · optional" />} testId="share-background">
      <p className="mt-1 text-meta text-ink-600">Where your posts come from, in your own words.</p>
      <div className="mt-3 flex flex-wrap gap-2">
        {backgroundChoices(nodes).map((b) => (
          <PickChip
            key={b.id}
            on={types.includes(b.id)}
            onClick={() => {
              setSaved(false)
              setTypes((t) => (t.includes(b.id) ? t.filter((x) => x !== b.id) : [...t, b.id]))
            }}
          >
            {b.label}
          </PickChip>
        ))}
      </div>
      <div className="mt-4">
        <ShortText
          label="In a sentence or two (optional)"
          hint="Self-described. Splitpost doesn't check or verify it, and it isn't shown on your profile."
          value={desc}
          onChange={(v) => {
            setSaved(false)
            setDesc(v)
          }}
          max={DESCRIPTION_MAX}
        />
      </div>
      {saved && <p className="mt-2 text-meta text-success" role="status">Saved.</p>}
      <button
        type="button"
        className={`${buttonClass('primary', 'sm')} mt-3`}
        disabled={busy || used > DESCRIPTION_MAX}
        data-testid="share-background-save"
        onClick={() =>
          void onSave({
            background: [...types.map((type) => ({ type })), ...withSubject.map((b) => ({ type: b.type, subject: b.subject, consentTextId: b.consentTextId ?? null }))],
            description: desc.trim() || null,
          }).then((ok) => setSaved(ok))
        }
      >
        Save
      </button>
    </Section>
  )
}

/** 13b (review and opt in) and 13c (on: change or withdraw). Wording: 24-CONSENT-WORDING section 1. */
function SummarySheet({
  open,
  onClose,
  consent,
  available,
  onChange,
}: {
  open: boolean
  onClose: () => void
  consent: ObservedSummaryConsent
  available: boolean
  onChange: (c: ObservedSummaryConsent) => void
}) {
  const api = useAppApi()
  const prefs = api.memberPreferences!
  const on = consent.recommendationSignal || consent.publicDisplay
  const [recs, setRecs] = useState(consent.recommendationSignal)
  const [pub, setPub] = useState(consent.publicDisplay)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const summary = useLoad<ObservedSummary | null>(async () => (open ? api.memberPreferences!.observedSummary() : null), [api, open])
  useEffect(() => {
    if (open) {
      setRecs(consent.recommendationSignal)
      setPub(consent.publicDisplay)
      setError(null)
    }
  }, [open, consent])
  const since = consent.history.filter((h) => h.action === 'opt_in').slice(-1)[0]?.recordedAt
  async function apply(want: { recommendation_signal: boolean; public_display: boolean }) {
    setBusy(true)
    setError(null)
    try {
      let c = consent
      const now = { recommendation_signal: consent.recommendationSignal, public_display: consent.publicDisplay }
      for (const scope of ['recommendation_signal', 'public_display'] as ObservedSummaryScope[]) {
        if (want[scope] === now[scope]) continue
        c = want[scope] ? await prefs.optInObserved(scope, OBSERVED_WORDING[scope]) : ((await prefs.withdrawObserved(scope)) ?? c)
      }
      onChange(c)
      onClose()
    } catch (e) {
      setError(e)
    } finally {
      setBusy(false)
    }
  }
  const box = (checked: boolean, set: (v: boolean) => void, text: string, testId: string) => (
    <label className={clsx('mt-2 flex items-start gap-3 rounded-2xl px-4 py-3 text-sm ring-1', checked ? 'bg-brand-50 ring-brand-100' : 'bg-white ring-ink-200')}>
      <input type="checkbox" checked={checked} disabled={busy || (!available && !checked)} onChange={(e) => set(e.target.checked)} className="mt-1 h-4 w-4 shrink-0 accent-brand-600" data-testid={testId} />
      <span className="font-semibold text-ink-900">{text}</span>
    </label>
  )
  const s = summary.data
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Summary from your posts"
      description="Made automatically from your recent public posts. It can be wrong, and it never replaces what you told us."
      footer={
        on ? (
          <>
            <div className="flex flex-wrap gap-2">
              <button type="button" className={`${buttonClass('primary')} flex-1`} disabled={busy || (!recs && !pub)} onClick={() => void apply({ recommendation_signal: recs, public_display: pub })}>
                Save
              </button>
              <button
                type="button"
                className={`${buttonClass('secondary')} flex-1 text-danger`}
                disabled={busy}
                onClick={() => void apply({ recommendation_signal: false, public_display: false })}
                data-testid="summary-withdraw"
              >
                Withdraw permission
              </button>
            </div>
            <p className="mt-2 text-meta text-ink-600">Withdrawing stops all use straight away and deletes the summary. You can allow it again later.</p>
          </>
        ) : (
          <>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className={`${buttonClass('primary')} flex-1`}
                disabled={busy || !available || (!recs && !pub)}
                onClick={() => void apply({ recommendation_signal: recs, public_display: pub })}
                data-testid="summary-allow"
              >
                Allow
              </button>
              <button type="button" className={`${buttonClass('secondary')} flex-1`} onClick={onClose}>
                Not now
              </button>
            </div>
            <p className="mt-2 text-meta text-ink-600">Off unless you allow it. Individual public posts can still appear in Discover by topic, as they do today.</p>
          </>
        )
      }
    >
      <div className="rounded-2xl bg-ink-50 px-4 py-3" data-testid="summary-content">
        {summary.loading && s === undefined ? (
          <Spinner label="Loading the summary…" />
        ) : s && s.available && (s.topics.length > 0 || s.purposes.length > 0) ? (
          <>
            {s.topics.length > 0 && (
              <>
                <p className="text-meta font-bold text-ink-700">Your posts are mostly about</p>
                <ul className="mt-1.5 flex flex-wrap gap-1.5">
                  {s.topics.slice(0, 8).map((t) => (
                    <li key={t.id} className="rounded-full bg-white px-2.5 py-0.5 text-meta font-semibold text-ink-700 ring-1 ring-ink-100">
                      {t.label}
                    </li>
                  ))}
                </ul>
              </>
            )}
            {s.purposes.length > 0 && (
              <>
                <p className="mt-3 text-meta font-bold text-ink-700">And mostly</p>
                <ul className="mt-1.5 flex flex-wrap gap-1.5">
                  {s.purposes.slice(0, 4).map((t) => (
                    <li key={t.id} className="rounded-full bg-white px-2.5 py-0.5 text-meta font-semibold text-ink-700 ring-1 ring-ink-100">
                      {t.label}
                    </li>
                  ))}
                </ul>
              </>
            )}
          </>
        ) : (
          <p className="text-meta text-ink-600">There isn't a summary of your posts yet.</p>
        )}
      </div>
      {on && since && (
        <p className="mt-3 rounded-2xl bg-success-tint px-4 py-3 text-sm text-success" data-testid="summary-on">
          <strong>On since {new Date(since).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}.</strong>{' '}
          {[consent.recommendationSignal && "Used to suggest you to people who'd enjoy your posts.", consent.publicDisplay && 'Shown on your profile.'].filter(Boolean).join(' ')}
        </p>
      )}
      {!available && !on && <Message tone="info">Allowing this isn't available yet.</Message>}
      <p className="mt-4 text-body font-semibold text-ink-900">You choose how it's used</p>
      {box(recs, setRecs, "Use it to suggest me to people who'd enjoy my posts", 'summary-recs')}
      {box(pub, setPub, 'Show it on my profile', 'summary-pub')}
      {error !== null && <ErrorNote error={error} />}
    </Sheet>
  )
}

// ---------------------------------------------------------------------------
// 08b (top): what a creator chose to show, on their profile. The server returns only what they made public.

export function CreatorShowsOnProfile({ memberId }: { memberId: string }) {
  const api = useAppApi()
  const flow = usePreferencesFlow()
  const creator = !!flow?.creator
  const shown = useLoad(async () => (creator && api.memberPreferences ? api.memberPreferences.creatorProfile(memberId).catch(() => null) : null), [creator, api, memberId])
  const p = shown.data
  if (!p || !p.available) return null
  const subjects = p.subjects.filter((s) => s.kind === 'interest').map((s) => s.label ?? s.id)
  const kinds = POST_KIND_NAMES(p.purposes.map((x) => x.id))
  if (subjects.length === 0 && kinds.length === 0) return null
  return (
    <div className="mt-3 space-y-1 text-meta text-ink-700" data-testid="creator-shows">
      {subjects.length > 0 && (
        <p>
          <span className="font-semibold text-ink-900">Shares about:</span> {subjects.join(', ')}
        </p>
      )}
      {kinds.length > 0 && (
        <p>
          <span className="font-semibold text-ink-900">Posts to:</span> {kinds.join(', ')}
        </p>
      )}
    </div>
  )
}
const POST_KIND_NAMES = (purposeIds: string[]) => {
  const ids = kindsOf(purposeIds)
  return POST_KINDS.filter((k) => ids.includes(k.id)).map((k) => k.name)
}

// ---------------------------------------------------------------------------
// 00o10: the later prompt for background, once, on your own profile after your third post.

const promptKey = (memberId: string) => `splitpost:background-prompt:${memberId}`
function promptState(memberId: string): string | null {
  try {
    return window.localStorage.getItem(promptKey(memberId))
  } catch {
    return null
  }
}
function setPromptState(memberId: string, v: 'later' | 'never') {
  try {
    window.localStorage.setItem(promptKey(memberId), v)
  } catch {
    // Without storage the prompt can show again on a later visit.
  }
}

export function BackgroundPrompt({ memberId, postCount }: { memberId: string; postCount: number }) {
  const api = useAppApi()
  const flow = usePreferencesFlow()
  const eligible = !!flow?.creator && postCount >= LATER_PROMPT_AFTER_POSTS && !promptState(memberId)
  const state = useLoad(
    async () => {
      const prefs = api.memberPreferences
      if (!eligible || !prefs) return false
      const p = await prefs.myCreatorProfile().catch(() => null)
      // Only for members who said what they share (Create and share in setup, or What you share), and only while their background is empty.
      return !!p?.available && p.subjects.length + p.purposes.length > 0 && p.background.length === 0 && !p.description
    },
    [eligible, api],
  )
  const [closed, setClosed] = useState<'later' | 'never' | null>(null)
  if (closed)
    return (
      <p className="mt-3 rounded-2xl bg-ink-100/70 px-4 py-3 text-sm text-ink-700" role="status" data-testid="background-prompt-closed">
        {closed === 'never' ? "We won't ask again. It's always in Settings › What you share." : "No problem. It's in Settings › What you share whenever you want it."}
      </p>
    )
  if (!state.data) return null
  const close = (v: 'later' | 'never') => {
    setPromptState(memberId, v)
    setClosed(v)
  }
  return (
    <section aria-labelledby="background-prompt-title" className="mt-3" data-testid="background-prompt">
      <Card className="p-4 ring-1 ring-brand-100">
        <div className="flex items-start justify-between gap-3">
          <h2 id="background-prompt-title" className="font-display text-base font-extrabold text-ink-900">
            Add a little about your background?
          </h2>
          <button type="button" onClick={() => close('later')} className="-mr-2 -mt-1 grid h-10 w-10 shrink-0 place-items-center rounded-full text-ink-500 hover:bg-ink-100" aria-label="Not now">
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>
        <p className="mt-1 text-meta text-ink-700">Optional. It helps us suggest your posts to people who'd enjoy them. Private: it isn't shown on your profile.</p>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <Link to="/app/settings/sharing" className={buttonClass('primary', 'sm')}>
            Add in Settings
          </Link>
          <button type="button" onClick={() => close('later')} className="text-sm font-semibold text-ink-600 underline underline-offset-2">
            Not now
          </button>
          <button type="button" onClick={() => close('never')} className="text-sm font-semibold text-ink-600 underline underline-offset-2">
            Don't ask again
          </button>
        </div>
      </Card>
    </section>
  )
}
