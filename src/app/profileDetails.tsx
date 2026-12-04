import clsx from 'clsx'
import { useEffect, useId, useState, type FormEvent, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Check, ExternalLink } from 'lucide-react'
import { Card, buttonClass } from '../components/ui'
import { Message, Spinner } from '../public/auth/AuthUi'
import {
  AppApiError,
  LIMITS,
  messageFor,
  normalizeWebsite,
  shortTextProblem,
  websiteLabel,
  type DiscoverMember,
  type MyDetails,
  type ProfileDetails,
  type Topic,
  type FollowSource,
} from './api'
import { useAppApi } from './AppApiContext'
import { MemberAvatarLink, MemberLink, MemberUsername, RelationshipButtons } from './components'
import { ProfilePictureField } from './avatars'
import { InviterCard } from './onboarding'
import { OfficialFollowCard, OfficialFollowNotice } from './official'
import { useFeaturesState } from './onboarding'
import { LIFTED_TOPIC_LIMIT, topicLimit, topicLimitProblem } from './preferencesModel'

/**
 * Profile details (Build 5, Stage 5.1): identity preference, interests, bio
 * and "Why should people follow you?". Used by first-time setup, the profile
 * editor, profile pages and Discover.
 *
 * The identity preference (kept in the data, no longer asked) only described
 * the member and never changed what they can do.
 */

/** Step N of M, as text and a progress bar. */
export function SetupProgress({ step, total, label, note }: { step: number; total: number; label: string; note?: string }) {
  return (
    <div className="space-y-2">
      <p className="text-sm font-semibold text-brand-700">
        Step {step} of {total}: {label}
        {note && <span className="font-medium text-ink-600"> · {note}</span>}
      </p>
      <div
        role="progressbar"
        aria-label="Profile setup"
        aria-valuemin={1}
        aria-valuemax={total}
        aria-valuenow={step}
        aria-valuetext={`Step ${step} of ${total}: ${label}`}
        className="h-2 overflow-hidden rounded-full bg-ink-100"
      >
        <div className="h-full rounded-full bg-brand-600 transition-[width]" style={{ width: `${(step / total) * 100}%` }} />
      </div>
    </div>
  )
}

/** We suggest at least this many interests (never required): fewer give thinner suggestions. */
export const SUGGESTED_TOPICS = 3

/** How many interests are chosen, nudging toward 3 without requiring any. */
export function topicProgress(n: number): string {
  if (n === 0) return 'Nothing chosen yet.'
  if (n < SUGGESTED_TOPICS) {
    const more = SUGGESTED_TOPICS - n
    return `${n} chosen. Pick ${more} more for better suggestions.`
  }
  if (n >= LIMITS.topics) return `${n} of ${LIMITS.topics} chosen, the most you can pick.`
  return `${n} of ${LIMITS.topics} chosen. That's enough to find your people.`
}

export function TopicPicker({
  topics,
  value,
  onChange,
  hideLegend,
  max = LIMITS.topics,
  legend = 'Your interests',
  hint,
  lifted,
}: {
  topics: Topic[]
  value: string[]
  onChange: (v: string[]) => void
  hideLegend?: boolean
  /** Creator posting topics use 3 (20261211000000); interests use 5. */
  max?: number
  legend?: string
  hint?: string
  /**
   * Interests while member_preferences is on (SP-MVP-EXT-001 A2): the server's technical safeguard (200) is the
   * limit, and the "suggest 3, up to 5" wording is not shown.
   */
  lifted?: { max: number }
}) {
  const id = useId()
  const limit = lifted ? lifted.max : max
  const full = value.length >= limit
  const enough = value.length >= SUGGESTED_TOPICS
  const interests = max === LIMITS.topics
  // Off after on: more than the limit already chosen (while member_preferences was on). They can be kept or removed.
  const over = !lifted && interests && value.length > max
  return (
    <fieldset>
      <legend className={hideLegend ? 'sr-only' : 'text-sm font-semibold text-ink-800'}>{legend}</legend>
      <p id={`${id}-hint`} className="mt-1 text-sm text-ink-500">
        {hint ?? (lifted ? 'Choose as many as you like, and change them any time.' : `We suggest at least ${SUGGESTED_TOPICS}. You can choose up to ${LIMITS.topics}, and change them any time.`)}
      </p>
      <p
        id={`${id}-count`}
        aria-live="polite"
        data-testid={interests ? 'topic-progress' : 'posting-topic-progress'}
        className={clsx('mt-1 text-sm font-semibold', (interests && !lifted ? enough : value.length > 0) ? 'text-brand-800' : 'text-ink-700')}
      >
        {lifted
          ? `${value.length} chosen`
          : over
            ? `${value.length} chosen. You can keep these; to add another, first remove some to get below ${max}.`
            : interests
              ? topicProgress(value.length)
              : `${value.length} of ${max} chosen`}
      </p>
      <div className="mt-3 flex flex-wrap gap-2" role="group" aria-describedby={`${id}-hint ${id}-count`}>
        {topics.map((t) => {
          const on = value.includes(t.slug)
          const disabled = !on && full
          return (
            <button
              key={t.slug}
              type="button"
              aria-pressed={on}
              disabled={disabled}
              onClick={() => onChange(on ? value.filter((s) => s !== t.slug) : [...value, t.slug])}
              className={clsx(
                'inline-flex min-h-11 items-center gap-1.5 rounded-full border px-4 text-sm font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-300',
                on ? 'border-brand-700 bg-brand-700 text-white' : 'border-ink-200 bg-white text-ink-800 hover:border-ink-300',
                disabled && 'cursor-not-allowed opacity-50',
              )}
            >
              {on && <Check className="h-4 w-4" aria-hidden="true" />}
              {t.label}
            </button>
          )
        })}
      </div>
    </fieldset>
  )
}

/** A one-paragraph text box with a live character count. */
export function ShortText({
  label,
  hint,
  value,
  onChange,
  max,
  placeholder,
}: {
  label: string
  hint: string
  value: string
  onChange: (v: string) => void
  max: number
  placeholder?: string
}) {
  const id = useId()
  const used = [...value.trim()].length
  return (
    <div>
      <label htmlFor={id} className="block text-sm font-semibold text-ink-800">
        {label}
      </label>
      <textarea
        id={id}
        value={value}
        rows={2}
        placeholder={placeholder}
        // One paragraph: line breaks become spaces as they're typed or pasted.
        onChange={(e) => onChange(e.target.value.replace(/[\r\n]+/g, ' '))}
        aria-describedby={`${id}-hint ${id}-count`}
        className="mt-1.5 block w-full resize-none rounded-2xl border border-ink-200 bg-white px-4 py-3 text-base text-ink-900 outline-none transition placeholder:text-ink-400 focus:border-brand-500 focus:ring-2 focus:ring-brand-200"
      />
      <div className="mt-1.5 flex justify-between gap-3 text-sm">
        <p id={`${id}-hint`} className="text-ink-500">
          {hint}
        </p>
        <p id={`${id}-count`} className={clsx('shrink-0 tabular-nums', used > max ? 'font-semibold text-danger' : 'text-ink-500')}>
          {used}/{max}
        </p>
      </div>
    </div>
  )
}

export function detailsProblem(d: ProfileDetails, limits?: { topics: number; stored: string[] }): string | null {
  return (
    shortTextProblem(d.bio ?? '', LIMITS.bio, 'your bio') ??
    shortTextProblem(d.followReason ?? '', LIMITS.followReason, 'this') ??
    (limits ? topicLimitProblem(d.topics, limits.stored, limits.topics) : d.topics.length > LIMITS.topics ? `Choose up to ${LIMITS.topics} interests.` : null)
  )
}

/** Only the four saved fields (never anything else the page holds). */
const fields = (d: ProfileDetails): ProfileDetails => ({ identity: d.identity, bio: d.bio, followReason: d.followReason, topics: d.topics })

/** The topic list, or null while loading or when the database has none. */
export function useTopics() {
  const api = useAppApi()
  const [topics, setTopics] = useState<Topic[] | null | undefined>(undefined)
  const [error, setError] = useState<unknown>(null)
  useEffect(() => {
    let live = true
    api.topics().then(
      (t) => live && setTopics(t),
      (e) => live && (setError(e), setTopics(null)),
    )
    return () => {
      live = false
    }
  }, [api])
  return { topics, error }
}

// ---------------------------------------------------------------------------
// First-time setup, after the name step: interests, bio and follow statement,
// then people to follow. Every step can be skipped; nothing here is required to
// use Splitpost. One account, one experience (BL-005): nobody is asked whether
// they create or consume; everyone can do both.

export const SETUP_STEPS = ['Your name', 'Your interests', 'About you', 'People to follow'] as const

export function DetailsSetup({ initial, onDone }: { initial: MyDetails; onDone: () => void }) {
  const api = useAppApi()
  const { topics } = useTopics()
  // Steps 3 to 5 (step 2, "what brings you here", was retired by BL-005; step 6,
  // "How My Split works", by SP-UX-001 UX-01: the app tour teaches it now).
  const [step, setStep] = useState(3)
  const [draft, setDraft] = useState<ProfileDetails>(fields(initial))
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const set = (patch: Partial<ProfileDetails>) => setDraft((d) => ({ ...d, ...patch }))
  const headingId = useId()
  // Bring the new step into view and move focus to its heading, for keyboards and screen readers.
  useEffect(() => {
    document.getElementById(headingId)?.focus()
  }, [step, headingId])

  async function saveAndContinue(e?: FormEvent) {
    e?.preventDefault()
    const p = detailsProblem(draft)
    if (p) {
      setProblem(p)
      return
    }
    setBusy(true)
    setProblem(null)
    try {
      await api.saveDetails(fields(draft))
      setStep(5)
    } catch (err) {
      setProblem(messageFor(err))
    } finally {
      setBusy(false)
    }
  }

  // While "Skip the rest" saves, the step buttons wait too, so a second tap
  // can't move to another step underneath the save.
  const shown = step - 1
  const label = SETUP_STEPS[shown - 1]
  const skip = (next: () => void, what: string) => (
    <button type="button" onClick={next} disabled={busy} className="text-sm font-semibold text-ink-600 underline underline-offset-2" aria-label={`Skip for now: ${what}`}>
      Skip for now
    </button>
  )

  let body: ReactNode
  if (step === 3) {
    body = (
      <>
        {topics === undefined && <Spinner label="Loading interests…" />}
        {topics === null && <Message tone="info">Interests aren't available right now. You can add them later from your profile.</Message>}
        <p className="text-body leading-relaxed text-ink-700">Choose what you love so we can help you find your people.</p>
        {topics && <TopicPicker topics={topics} value={draft.topics} onChange={(t) => set({ topics: t })} hideLegend />}
        <div className="flex items-center justify-between gap-3">
          <span />
          <div className="flex items-center gap-4">
            {skip(() => (set({ topics: [] }), setStep(4)), 'your interests')}
            <button type="button" disabled={busy} onClick={() => setStep(4)} className={buttonClass('primary')}>
              Continue
            </button>
          </div>
        </div>
      </>
    )
  } else if (step === 4) {
    body = (
      <form onSubmit={saveAndContinue} className="space-y-4" noValidate>
        <ProfilePictureField optionalNote />
        <ShortText
          label="Short bio"
          hint="Optional. One line about you."
          value={draft.bio ?? ''}
          onChange={(bio) => set({ bio })}
          max={LIMITS.bio}
          placeholder="Home cook sharing budget recipes from Toronto."
        />
        <ShortText
          label="Why should people follow you?"
          hint="Optional. Shown on your profile and in Discover."
          value={draft.followReason ?? ''}
          onChange={(followReason) => set({ followReason })}
          max={LIMITS.followReason}
          placeholder="A new 20-minute recipe every week."
        />
        {problem && <Message tone="error">{problem}</Message>}
        <div className="flex items-center justify-between gap-3">
          <button type="button" disabled={busy} onClick={() => setStep(3)} className={buttonClass('secondary')}>
            Back
          </button>
          <button type="submit" disabled={busy} className={buttonClass('primary')}>
            {busy ? 'Saving…' : 'Save and continue'}
          </button>
        </div>
      </form>
    )
  } else {
    body = (
      <>
        <Message tone="success">Your profile is saved. You can change it any time from Profile.</Message>
        <OfficialFollowCard />
        <InviterCard />
        <SuggestedPeople heading={null} emptyText="No suggestions yet. As more members join, people who share your interests will appear here." />
        <div className="flex flex-col gap-2 sm:flex-row">
          <Link to="/app/new" onClick={onDone} className={`${buttonClass('secondary')} w-full sm:w-auto`}>
            Write my first post
          </Link>
          <button type="button" onClick={onDone} className={`${buttonClass('primary')} w-full sm:flex-1`}>
            Go to my feed
          </button>
        </div>
      </>
    )
  }

  return (
    <main id="main" className="px-4 py-8 sm:py-14">
      <div className="mx-auto max-w-md space-y-5">
        <SetupProgress step={shown} total={SETUP_STEPS.length} label={label} />
        <Card className="space-y-5 p-5 sm:p-6">
          <h1 id={headingId} tabIndex={-1} className="font-display text-2xl font-extrabold text-ink-900 outline-none">
            {step === 3 && 'What are you into?'}
            {step === 4 && 'Tell people about you'}
            {step === 5 && 'People you might like'}
          </h1>
          {body}
        </Card>
        {step < 5 && (
          <p className="text-center text-sm text-ink-500">
            Everything here is optional.{' '}
            <button type="button" onClick={() => void saveAndContinue()} disabled={busy} className="font-semibold text-brand-700 underline underline-offset-2">
              Skip the rest
            </button>
          </p>
        )}
        {step < 5 && <OfficialFollowNotice />}
      </div>
    </main>
  )
}

// ---------------------------------------------------------------------------
// Editing details later, from Profile.

export function DetailsEditor() {
  const api = useAppApi()
  const { topics } = useTopics()
  // The interest limit: 5, or the server's 200 while member_preferences is on. Interests stored while it was on are
  // kept when it is off again (only newly added ones count against 5).
  const features = useFeaturesState()
  const lifted = features?.memberPreferences === true
  const [stored, setStored] = useState<string[]>([])
  const [draft, setDraft] = useState<ProfileDetails | null | undefined>(undefined)
  const [loadError, setLoadError] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)
  // Link in bio (BL-002): saved with the other details.
  const [website, setWebsite] = useState('')
  const [storedWebsite, setStoredWebsite] = useState<string | null>(null)
  useEffect(() => {
    let live = true
    api.myDetails().then(
      (d) => live && (setDraft(d), setStored(d?.topics ?? [])),
      (e) => live && setLoadError(e),
    )
    api.myWebsite().then(
      (w) => live && (setWebsite(w ?? ''), setStoredWebsite(w)),
      () => undefined,
    )
    return () => {
      live = false
    }
  }, [api])

  if (loadError !== null) return <Message tone="error">{messageFor(loadError)}</Message>
  if (draft === undefined) return <Spinner label="Loading your details…" />
  // A database without profile details: nothing to edit yet.
  if (draft === null) return null
  const set = (patch: Partial<ProfileDetails>) => {
    setSaved(false)
    setDraft((d) => (d ? { ...d, ...patch } : d))
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!draft) return
    const p = detailsProblem(draft, { topics: topicLimit(features), stored })
    if (p) {
      setProblem(p)
      return
    }
    const link = normalizeWebsite(website)
    if ('error' in link) {
      setProblem(messageFor(new AppApiError(link.error)))
      return
    }
    setBusy(true)
    setProblem(null)
    try {
      await api.saveDetails(fields(draft))
      setStored(draft.topics)
      if (link.url !== storedWebsite) {
        const stored = await api.setMyWebsite(link.url ?? '')
        setStoredWebsite(stored)
        setWebsite(stored ?? '')
      }
      setSaved(true)
    } catch (err) {
      setProblem(messageFor(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} className="space-y-5" noValidate aria-labelledby="about-you-title">
      <h2 id="about-you-title" className="font-display text-lg font-bold text-ink-900">
        About you
      </h2>
      {topics && (
        <TopicPicker topics={topics} value={draft.topics} onChange={(t) => set({ topics: t })} lifted={lifted ? { max: LIFTED_TOPIC_LIMIT } : undefined} />
      )}
      <ShortText label="Short bio" hint="Optional. One line about you." value={draft.bio ?? ''} onChange={(bio) => set({ bio })} max={LIMITS.bio} />
      <WebsiteField
        value={website}
        onChange={(v) => {
          setSaved(false)
          setWebsite(v)
        }}
      />
      <ShortText
        label="Why should people follow you?"
        hint="Optional. Shown on your profile and in Discover."
        value={draft.followReason ?? ''}
        onChange={(followReason) => set({ followReason })}
        max={LIMITS.followReason}
      />
      {problem && <Message tone="error">{problem}</Message>}
      {saved && !problem && <Message tone="success">Saved.</Message>}
      <button type="submit" disabled={busy} className={`${buttonClass('primary')} w-full`}>
        {busy ? 'Saving…' : 'Save details'}
      </button>
    </form>
  )
}

/** The one optional link in bio. Empty removes it. */
function WebsiteField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const id = useId()
  return (
    <div>
      <label htmlFor={id} className="block text-sm font-semibold text-ink-800">
        Website
      </label>
      <p id={`${id}-hint`} className="mt-0.5 text-meta text-ink-600">
        Optional. One link people can open from your profile, such as your shop or portfolio. Leave it empty to remove it.
      </p>
      <input
        id={id}
        type="url"
        inputMode="url"
        autoComplete="url"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        maxLength={200}
        placeholder="https://example.com"
        aria-describedby={`${id}-hint`}
        className="mt-2 block w-full rounded-2xl border border-ink-200 bg-white px-4 py-3 text-body text-ink-900 outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-200"
      />
    </div>
  )
}

// ---------------------------------------------------------------------------
// Showing details.

export function TopicTags({ slugs, topics, highlight }: { slugs: string[]; topics: Topic[] | null | undefined; highlight?: string[] }) {
  if (slugs.length === 0) return null
  const label = (s: string) => topics?.find((t) => t.slug === s)?.label ?? s
  return (
    <ul className="flex flex-wrap gap-1.5" aria-label="Interests">
      {slugs.map((s) => (
        <li
          key={s}
          className={clsx(
            'rounded-full px-2.5 py-0.5 text-meta font-semibold',
            highlight?.includes(s) ? 'bg-brand-50 text-brand-800 ring-1 ring-brand-100' : 'bg-ink-100/70 text-ink-700',
          )}
        >
          {label(s)}
        </li>
      ))}
    </ul>
  )
}

/** Bio, identity, follow statement and interests, for a profile page. Shows nothing when empty. */
export function MemberAbout({ details, topics, website }: { details: ProfileDetails | null | undefined; topics: Topic[] | null | undefined; website?: string | null }) {
  if (!details && !website) return null
  // The goal question is private personalization (unified account): never shown as a public label.
  const bio = details?.bio ?? null
  const followReason = details?.followReason ?? null
  const slugs = details?.topics ?? []
  if (!bio && !followReason && slugs.length === 0 && !website) return null
  return (
    <div className="mt-4 space-y-3" data-testid="member-about">
      {bio && <p className="text-body leading-relaxed text-ink-800">{bio}</p>}
      {website && <WebsiteLink url={website} />}
      {followReason && (
        <div className="rounded-2xl bg-brand-50 px-4 py-3 ring-1 ring-brand-100">
          <p className="text-meta font-semibold text-brand-800">Why follow</p>
          <p className="text-body leading-relaxed text-ink-900">{followReason}</p>
        </div>
      )}
      <TopicTags slugs={slugs} topics={topics} />
    </div>
  )
}

/**
 * A member's link in bio (BL-002): opens in a new tab, never passes the
 * Splitpost page on (noopener, noreferrer), and is marked as member content
 * (nofollow, ugc). Only addresses the server accepted ever reach here.
 */
export function WebsiteLink({ url }: { url: string }) {
  return (
    <a
      href={url}
      target="_blank"
      rel="nofollow ugc noopener noreferrer"
      className="inline-flex max-w-full items-center gap-1.5 text-body font-semibold text-brand-700 underline underline-offset-2"
      data-testid="member-website"
    >
      <ExternalLink className="h-4 w-4 shrink-0" aria-hidden="true" />
      <span className="truncate">{websiteLabel(url)}</span>
    </a>
  )
}

/** A Discover or suggestion card: who they are, why to follow, shared interests, and the follow buttons. */
export function PersonSummary({
  member,
  topics,
  onChange,
  myTopics,
  source = 'discover',
  variant = 'card',
}: {
  member: DiscoverMember
  topics: Topic[] | null | undefined
  onChange: (next: { followedByMe: boolean; inMyClique: boolean }) => void | Promise<void>
  myTopics?: string[]
  /** Where a follow from this card starts (20261204000000 adds 'search'). */
  source?: FollowSource
  /** 'row': the compact recommendation row (Discover, Nov 28). 'hero': the visual hero card (SP-REFINE-001). */
  variant?: 'card' | 'hero' | 'row'
}) {
  const profile = `/app/u/${member.username}`
  const d = member.details
  if (variant === 'row')
    return (
      <div className="flex items-center gap-3 py-2.5" data-testid="person-row">
        <MemberAvatarLink member={member} size={44} />
        <div className="min-w-0 flex-1 leading-tight">
          {/* Name and username together, so the username is never cut off by a long reason (UX-004-02). */}
          <p className="flex min-w-0 items-baseline gap-1.5">
            <MemberLink member={member} className="min-w-0 truncate" />
            <MemberUsername member={member} className="min-w-0 max-w-[50%] truncate text-meta text-ink-500" />
          </p>
          <p className="mt-0.5 truncate text-meta text-ink-600" data-testid="person-reason">
            {personReason(member, topics, myTopics, false)}
          </p>
          {d?.bio && <p className="mt-0.5 truncate text-meta text-ink-800">{d.bio}</p>}
        </div>
        <RelationshipButtons member={member} onChange={onChange} source={source} compact />
      </div>
    )
  if (variant === 'hero')
    return (
      <div className="overflow-hidden rounded-[26px] bg-white shadow-[0_10px_30px_-18px_rgb(23_47_112/0.55),0_0_0_1px_rgb(19_25_27/0.05)]" data-testid="discover-hero-card">
        <div className="relative isolate overflow-hidden bg-brand-600 px-5 pb-5 pt-6 text-white">
          {/* The brand's split diagonal, as on the website heroes: designed without needing a photo. */}
          <span aria-hidden="true" className="absolute inset-0 -z-10 bg-[linear-gradient(118deg,transparent_0_58%,rgb(255_255_255/0.07)_58%_100%)]" />
          <span aria-hidden="true" className="absolute -right-10 -top-10 -z-10 h-40 w-40 rounded-full bg-sp-accent/25" />
          <span className="flex w-fit">
            <MemberAvatarLink member={member} size={64} ring="surface" className="[--avatar-gap:rgb(255_255_255/0.9)]" />
          </span>
          <p className="mt-3 font-display text-title-lg font-extrabold leading-tight">
            <Link to={profile} className="hover:underline">
              {member.displayName}
            </Link>
          </p>
          <p className="text-meta text-sp-muted-on-dark">
            <MemberUsername member={member} /> · {member.postCount} {member.postCount === 1 ? 'post' : 'posts'} · {member.followerCount}{' '}
            {member.followerCount === 1 ? 'follower' : 'followers'}
          </p>
          {d?.bio && <p className="mt-2 text-body leading-relaxed text-white">{d.bio}</p>}
          {(member.sharedTopics ?? 0) > 0 && (
            <p className="mt-3 inline-flex rounded-full bg-white/15 px-3 py-1 text-meta font-semibold ring-1 ring-white/30">
              Shares {member.sharedTopics} of your interests
            </p>
          )}
        </div>
        <div className="flex flex-col gap-2 p-4 sm:flex-row sm:items-start sm:justify-between">
          <RelationshipButtons member={member} onChange={onChange} source={source} postsHref={member.postCount > 0 ? `${profile}#posts` : undefined} />
          {member.postCount > 0 && (
            <Link to={`${profile}#posts`} aria-label={`See posts by ${member.displayName}`} className="text-sm font-semibold text-brand-700 underline sm:mt-1.5">
              See posts
            </Link>
          )}
        </div>
      </div>
    )
  return (
    <Card className="p-4">
      <div className="flex min-w-0 items-center gap-3">
        <MemberAvatarLink member={member} size={44} />
        <div className="min-w-0 flex-1 leading-tight">
          <MemberLink member={member} className="block truncate" />
          <p className="truncate text-meta text-ink-500">
            <MemberUsername member={member} />
            {' · '}
            {member.postCount} {member.postCount === 1 ? 'post' : 'posts'} · {member.followerCount} {member.followerCount === 1 ? 'follower' : 'followers'}
          </p>
        </div>
      </div>
      {d?.bio && <p className="mt-3 text-body leading-relaxed text-ink-800">{d.bio}</p>}
      {d?.followReason && (
        <p className="mt-2 text-body leading-relaxed text-ink-800">
          <span className="font-semibold text-brand-800">Why follow: </span>
          {d.followReason}
        </p>
      )}
      {d && d.topics.length > 0 && (
        <div className="mt-3">
          <TopicTags slugs={d.topics} topics={topics} highlight={myTopics} />
          {member.sharedTopics ? <p className="mt-1.5 text-meta text-ink-500">Shares {member.sharedTopics} of your interests</p> : null}
        </div>
      )}
      <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <RelationshipButtons member={member} onChange={onChange} source={source} postsHref={member.postCount > 0 ? `${profile}#posts` : undefined} />
        {member.postCount > 0 && (
          <Link to={`${profile}#posts`} aria-label={`See posts by ${member.displayName}`} className="text-sm font-semibold text-brand-700 underline sm:mt-1.5">
            See posts
          </Link>
        )}
      </div>
    </Card>
  )
}

/**
 * Why this person is suggested, from what is already known about them and
 * nothing else: interests shared with you, or what they post about, then how
 * many posts they have. No signal is invented.
 */
export function personReason(member: DiscoverMember, topics: Topic[] | null | undefined, myTopics?: string[], withUsername = true) {
  const label = (slug: string) => topics?.find((t) => t.slug === slug)?.label
  const theirs = member.details?.topics ?? []
  const shared = myTopics ? theirs.filter((t) => myTopics.includes(t)) : []
  const parts: string[] = []
  if ((member.sharedTopics ?? 0) > 0 || shared.length > 0) {
    const first = shared[0] ? label(shared[0]) : undefined
    const n = member.sharedTopics ?? shared.length
    parts.push(first ? `Also into ${first}${n > 1 ? ` and ${n - 1} more of your interests` : ''}` : `Shares ${n} of your interests`)
  } else if (theirs[0] && label(theirs[0])) parts.push(`Posts about ${label(theirs[0])}`)
  parts.push(member.postCount === 0 ? 'No posts yet' : `${member.postCount} ${member.postCount === 1 ? 'post' : 'posts'}`)
  if (withUsername) parts.push(`@${member.username}`)
  return parts.join(' · ')
}

/**
 * People the member doesn't follow yet, shared interests first. Shows
 * nothing on a database without profile details (the list is empty).
 */
export function SuggestedPeople({
  heading = 'Suggested for you',
  emptyText,
  limit = 5,
  variant = 'card',
}: {
  heading?: string | null
  emptyText?: string
  limit?: number
  /** 'row' for the compact list (Home); setup keeps the fuller card with bio and why to follow. */
  variant?: 'card' | 'row'
}) {
  const api = useAppApi()
  const { topics } = useTopics()
  const [people, setPeople] = useState<DiscoverMember[] | undefined>(undefined)
  const [mine, setMine] = useState<string[]>([])
  const [error, setError] = useState<unknown>(null)
  useEffect(() => {
    let live = true
    Promise.all([api.suggested(), api.myDetails().catch(() => null)]).then(
      ([s, d]) => {
        if (!live) return
        setPeople(s.slice(0, limit))
        setMine(d?.topics ?? [])
      },
      (e) => live && setError(e),
    )
    return () => {
      live = false
    }
  }, [api, limit])

  if (error !== null) return <Message tone="error">{messageFor(error)}</Message>
  if (people === undefined) return <Spinner label="Finding people for you…" />
  if (people.length === 0) return emptyText ? <Message tone="info">{emptyText}</Message> : null
  return (
    <section aria-labelledby={heading ? 'suggested-title' : undefined} aria-label={heading ? undefined : 'Suggested people'} data-testid="suggested-people">
      {heading && (
        <h2 id="suggested-title" className="mb-2 font-display text-lg font-bold text-ink-900">
          {heading}
        </h2>
      )}
      <ul className={variant === 'row' ? 'divide-y divide-ink-100' : 'space-y-3'}>
        {people.map((m) => (
          <li key={m.id}>
            <PersonSummary
              variant={variant}
              member={m}
              topics={topics}
              myTopics={mine}
              // Keep the new state locally: suggestions leave out people you follow,
              // so refetching would drop the person (and lose "In your Clique").
              onChange={(next) => setPeople((list) => list?.map((p) => (p.id === m.id ? { ...p, ...next } : p)))}
            />
          </li>
        ))}
      </ul>
    </section>
  )
}
