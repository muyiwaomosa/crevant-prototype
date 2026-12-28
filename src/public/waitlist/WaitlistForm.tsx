import clsx from 'clsx'
import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { buttonClass } from '../../components/ui'
import { readAcquisition, type WaitlistConfig } from './config'
import { mountTurnstile, type MountTurnstile, type TurnstileWidget } from './turnstile'
import { PRIVACY_CONTACT } from '../privacy/contact'
import { JoinSuccess } from './JoinSuccess'
import {
  AUDIENCE_LABELS,
  AUDIENCE_SIZES,
  CONTENT_INTERESTS,
  FEEDBACK,
  FEEDBACK_LABELS,
  FORM_HEADLINE,
  FORM_SUBLINE,
  FREQUENCY_LABELS,
  HEARD_VIA,
  HEARD_VIA_LABELS,
  INTEREST_LABELS,
  MOTIVATION_MAX,
  PARTICIPATION,
  PARTICIPATION_LABELS,
  PLATFORM_LABELS,
  PLATFORMS,
  PROFILE_URL_MAX,
  PUBLISHING_FREQUENCIES,
  REQUIRES_CREATOR_ANSWERS,
  SHOWS_CREATOR_QUESTIONS,
  countryOptions,
  foldMotivation,
  motivationOk,
  normaliseProfileUrl,
} from './application'

// The pilot waitlist application (SP-PRODUCT-005A, founder decisions of Dec 18, 2026). Rendered only when
// readWaitlistConfig() returns a configuration, which needs the approved privacy notice (docs/WAITLIST.md).
//
// Mobile first, one column, progressive disclosure: the creator questions appear only for someone creating,
// both creating and supporting, or exploring becoming a creator (required for the first two, optional for
// exploring), and disappear (with their answers) if the choice changes. Required: email, country (chosen by the
// person, never guessed), how they see themselves using Splitpost, at least one content interest, a short
// motivation, feedback willingness, 18+ and consent. Optional: how they heard about Splitpost.
//
// The answers are for recruiting the pilot only: everyone who joins gets the same membership. There is no
// marketing consent option; the server refuses to store one either way.

type Outcome = 'idle' | 'sending' | 'ok' | 'closed' | 'rate_limited' | 'verification_failed' | 'notice_changed' | 'invalid' | 'error'

const MESSAGES: Partial<Record<Outcome, string>> = {
  closed: "The waitlist isn't open right now. Please try again later.",
  rate_limited: 'Too many attempts. Please try again later.',
  verification_failed: 'Please complete the check above and try again.',
  notice_changed: 'Our privacy notice has been updated. Please reload the page and try again.',
  invalid: 'Some details look wrong. Please check them and try again.',
  error: 'Something went wrong. Please try again.',
}

type ErrorKey =
  | 'email' | 'country' | 'participation' | 'platform' | 'audience' | 'frequency' | 'link' | 'interests' | 'motivation' | 'feedback'
  | 'age' | 'consent' | 'check'
type Errors = Partial<Record<ErrorKey, string>>

export function WaitlistForm({
  config,
  mount = mountTurnstile,
  fetchImpl = (...a: Parameters<typeof fetch>) => fetch(...a),
  search = typeof window !== 'undefined' ? window.location.search : '',
  onSuccess,
}: {
  config: WaitlistConfig
  mount?: MountTurnstile
  fetchImpl?: typeof fetch
  search?: string
  /** Called once the server confirms the signup ('ok'). The page then shows the success screen in place of everything. */
  onSuccess?: () => void
}) {
  const [email, setEmail] = useState('')
  const [country, setCountry] = useState('')
  const [participation, setParticipation] = useState('')
  const [platform, setPlatform] = useState('')
  const [audience, setAudience] = useState('')
  const [frequency, setFrequency] = useState('')
  const [link, setLink] = useState('')
  const [interests, setInterests] = useState<string[]>([])
  const [motivation, setMotivation] = useState('')
  const [feedback, setFeedback] = useState('')
  const [heardVia, setHeardVia] = useState('')
  const [website, setWebsite] = useState('')
  const [age, setAge] = useState(false)
  const [consent, setConsent] = useState(false)
  const [token, setToken] = useState<string | null>(null)
  const [errors, setErrors] = useState<Errors>({})
  const [outcome, setOutcome] = useState<Outcome>('idle')
  const box = useRef<HTMLDivElement>(null)
  const widget = useRef<TurnstileWidget | null>(null)
  const countries = useMemo(() => countryOptions(), [])

  const showsCreator = SHOWS_CREATOR_QUESTIONS.includes(participation)
  const needsCreator = REQUIRES_CREATOR_ANSWERS.includes(participation)
  const motivationLength = [...foldMotivation(motivation)].length

  useEffect(() => {
    let cancelled = false
    if (!box.current) return
    mount(box.current, config.turnstileSiteKey, setToken)
      .then((w) => {
        if (cancelled) w.remove()
        else widget.current = w
      })
      .catch(() => setErrors((e) => ({ ...e, check: 'The security check could not load. Please refresh the page.' })))
    return () => {
      cancelled = true
      widget.current?.remove()
    }
  }, [mount, config.turnstileSiteKey])

  function validate(): Errors {
    const e: Errors = {}
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim())) e.email = 'Please enter a valid email address.'
    if (!country) e.country = 'Please choose your country.'
    if (!participation) e.participation = 'Please choose how you see yourself using Splitpost.'
    if (needsCreator && !platform) e.platform = 'Please choose your primary platform.'
    if (needsCreator && !audience) e.audience = 'Please choose your audience size.'
    if (needsCreator && !frequency) e.frequency = 'Please choose how often you publish.'
    if (showsCreator && link.trim() && !normaliseProfileUrl(link)) e.link = 'Please enter a full https:// link to your public profile, or leave it empty.'
    if (!interests.length) e.interests = 'Please choose at least one.'
    if (!foldMotivation(motivation)) e.motivation = 'Please tell us in a sentence or two.'
    else if (!motivationOk(motivation)) e.motivation = `Please keep it to ${MOTIVATION_MAX} characters of plain text (no < or >).`
    if (!feedback) e.feedback = 'Please choose an answer.'
    if (!age) e.age = "Please confirm you're 18 or older."
    if (!consent) e.consent = 'Please agree so we can contact you about the pilot.'
    if (!token) e.check = 'Please complete the check below.'
    return e
  }

  async function submit(ev: FormEvent) {
    ev.preventDefault()
    const e = validate()
    setErrors(e)
    if (Object.keys(e).length) {
      // Take keyboard and screen reader users to the first question that needs attention.
      // After React has marked them (aria-invalid) on the next render.
      setTimeout(() => document.querySelector<HTMLElement>('[data-waitlist-form] [aria-invalid="true"]')?.focus(), 0)
      return
    }
    setOutcome('sending')
    const { source, creatorRef } = readAcquisition(search)
    const body = {
      email: email.trim(),
      country,
      participation,
      contentInterests: CONTENT_INTERESTS.filter((c) => interests.includes(c)),
      motivation: foldMotivation(motivation),
      feedbackWilling: feedback,
      // Creator answers only while the creator questions are shown.
      platform: showsCreator && platform ? platform : null,
      audienceSize: showsCreator && audience ? audience : null,
      publishingFrequency: showsCreator && frequency ? frequency : null,
      creatorProfileUrl: showsCreator && link.trim() ? normaliseProfileUrl(link) : null,
      heardVia: heardVia || null,
      source,
      ageConfirmed: age,
      waitlistConsent: consent,
      noticeVersion: config.noticeVersion,
      creatorRef,
      turnstileToken: token,
      website,
    }
    let next: Outcome = 'error'
    try {
      const res = await fetchImpl(config.endpoint, {
        method: 'POST',
        // JSON only: no key or token. The server function checks the origin,
        // Turnstile and its own switches.
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      const data = (await res.json().catch(() => ({}))) as { status?: string }
      const s = data.status
      next = s === 'ok' || s === 'closed' || s === 'rate_limited' || s === 'verification_failed' || s === 'notice_changed' || s === 'invalid' ? s : 'error'
    } catch {
      next = 'error'
    }
    setOutcome(next)
    if (next === 'ok') onSuccess?.()
    if (next !== 'ok') {
      // A Turnstile token works once: get a fresh one for the next try.
      setToken(null)
      widget.current?.reset()
    }
  }

  // Only after the server confirmed the signup (a repeat signup also answers
  // 'ok'). With onSuccess the page swaps in the success screen; on its own the
  // form shows it in its place.
  if (outcome === 'ok') return onSuccess ? null : <JoinSuccess />

  const field = 'mt-1.5 block w-full rounded-2xl border border-ink-200 bg-white px-4 py-3 text-base text-ink-900 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-200'
  const err = (id: ErrorKey) =>
    errors[id] ? (
      <p id={`wl-${id}-error`} className="mt-1.5 text-sm font-medium text-red-700">
        {errors[id]}
      </p>
    ) : null
  const describedBy = (id: ErrorKey, help?: string) => [errors[id] ? `wl-${id}-error` : null, help ?? null].filter(Boolean).join(' ') || undefined
  const optional = <span className="font-normal text-ink-500">Optional</span>
  const pill = (on: boolean) =>
    clsx(
      'flex cursor-pointer items-center gap-3 rounded-2xl px-4 py-3 text-left text-[15px] ring-1 focus-within:ring-2 focus-within:ring-brand-500',
      on ? 'bg-brand-50 font-semibold text-ink-900 ring-brand-500' : 'bg-paper text-ink-700 ring-ink-200',
    )
  const chip = (on: boolean) =>
    clsx(
      'cursor-pointer rounded-full px-3.5 py-2 text-sm ring-1 focus-within:ring-2 focus-within:ring-brand-500',
      on ? 'bg-brand-600 text-white ring-brand-600' : 'bg-paper text-ink-700 ring-ink-200',
    )
  const select = (id: string, label: ReactNode, value: string, set: (v: string) => void, options: Array<[string, string]>, errKey?: ErrorKey, helpText?: string) => {
    const help = helpText ? `${id}-help` : undefined
    return (
      <div>
        <label htmlFor={id} className="font-semibold text-ink-900">
          {label}
        </label>
        <select
          id={id}
          value={value}
          onChange={(e) => set(e.target.value)}
          aria-invalid={errKey ? !!errors[errKey] : undefined}
          aria-describedby={errKey ? describedBy(errKey, help) : help}
          className={field}
        >
          <option value="">Choose one</option>
          {options.map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </select>
        {helpText && (
          <p id={help} className="mt-1.5 text-sm text-ink-500">
            {helpText}
          </p>
        )}
        {errKey ? err(errKey) : null}
      </div>
    )
  }

  return (
    <form
      data-testid="waitlist-form"
      data-waitlist-form
      noValidate
      onSubmit={submit}
      aria-labelledby="wl-form-title"
      className="mt-8 space-y-7 rounded-3xl bg-white p-5 ring-1 ring-ink-100 sm:p-7"
    >
      <div>
        <h2 id="wl-form-title" className="font-display text-2xl font-bold leading-tight text-ink-900">
          {FORM_HEADLINE}
        </h2>
        <p className="mt-1.5 text-ink-600">{FORM_SUBLINE}</p>
      </div>

      <div>
        <label htmlFor="wl-email" className="font-semibold text-ink-900">
          Email address
        </label>
        <input
          id="wl-email"
          type="email"
          autoComplete="email"
          inputMode="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          aria-invalid={!!errors.email}
          aria-describedby={describedBy('email', 'wl-email-help')}
          className={field}
        />
        <p id="wl-email-help" className="mt-1.5 text-sm text-ink-500">
          We'll use this to contact you about the pilot.
        </p>
        {err('email')}
      </div>

      {select('wl-country', 'Country', country, setCountry, countries, 'country', 'Where you live. You choose it; we never work it out from your connection.')}

      <fieldset data-testid="waitlist-participation" aria-describedby={describedBy('participation')}>
        <legend className="font-semibold text-ink-900">How do you see yourself using Splitpost?</legend>
        <div className="mt-2 grid gap-2">
          {PARTICIPATION.map((value) => (
            <label key={value} className={pill(participation === value)}>
              <input
                type="radio"
                name="wl-participation"
                value={value}
                className="h-4 w-4 shrink-0 accent-brand-600"
                checked={participation === value}
                aria-invalid={!!errors.participation}
                onChange={() => setParticipation(value)}
              />
              {PARTICIPATION_LABELS[value]}
            </label>
          ))}
        </div>
        <p className="mt-2 text-sm text-ink-500">This helps us plan the pilot. Everyone who joins gets the same Splitpost.</p>
        {err('participation')}
      </fieldset>

      {showsCreator && (
        <fieldset data-testid="waitlist-creator" className="space-y-4 rounded-2xl bg-paper p-4 ring-1 ring-ink-100">
          <legend className="sr-only">About what you create</legend>
          <p className="text-sm font-semibold text-ink-800">
            About what you create{needsCreator ? '' : ' (optional)'}
          </p>
          {select('wl-platform', needsCreator ? 'Primary platform' : <>Primary platform {optional}</>, platform, setPlatform,
            PLATFORMS.map((v) => [v, PLATFORM_LABELS[v]]), 'platform')}
          {select('wl-audience', needsCreator ? 'Audience size' : <>Audience size {optional}</>, audience, setAudience,
            AUDIENCE_SIZES.map((v) => [v, AUDIENCE_LABELS[v]]), 'audience')}
          {select('wl-frequency', needsCreator ? 'How often do you publish?' : <>How often do you publish? {optional}</>, frequency, setFrequency,
            PUBLISHING_FREQUENCIES.map((v) => [v, FREQUENCY_LABELS[v]]), 'frequency')}
          <div>
            <label htmlFor="wl-link" className="font-semibold text-ink-900">
              Public profile link {optional}
            </label>
            <input
              id="wl-link"
              type="url"
              inputMode="url"
              autoComplete="url"
              placeholder="https://"
              maxLength={PROFILE_URL_MAX}
              value={link}
              onChange={(e) => setLink(e.target.value)}
              aria-invalid={!!errors.link}
              aria-describedby={describedBy('link', 'wl-link-help')}
              className={field}
            />
            <p id="wl-link-help" className="mt-1.5 text-sm text-ink-500">
              Only if you'd like us to see your work. We only look at it when choosing the pilot creators.
            </p>
            {err('link')}
          </div>
        </fieldset>
      )}

      <fieldset aria-describedby={describedBy('interests', 'wl-interests-help')}>
        <legend className="font-semibold text-ink-900">What content interests you most?</legend>
        <p id="wl-interests-help" className="mt-1 text-sm text-ink-500">
          Choose at least one.
        </p>
        <div className="mt-2 flex flex-wrap gap-2">
          {CONTENT_INTERESTS.map((value) => {
            const on = interests.includes(value)
            return (
              <label key={value} className={chip(on)}>
                <input
                  type="checkbox"
                  className="sr-only"
                  checked={on}
                  aria-invalid={!!errors.interests}
                  onChange={() => setInterests((xs) => (on ? xs.filter((x) => x !== value) : [...xs, value]))}
                />
                {INTEREST_LABELS[value]}
              </label>
            )
          })}
        </div>
        {err('interests')}
      </fieldset>

      <div>
        <label htmlFor="wl-motivation" className="font-semibold text-ink-900">
          Why would you like to join the pilot?
        </label>
        <textarea
          id="wl-motivation"
          rows={3}
          value={motivation}
          onChange={(e) => setMotivation(e.target.value)}
          aria-invalid={!!errors.motivation}
          aria-describedby={describedBy('motivation', 'wl-motivation-count')}
          className={field}
        />
        <p id="wl-motivation-count" className={clsx('mt-1.5 text-sm', motivationLength > MOTIVATION_MAX ? 'font-semibold text-red-700' : 'text-ink-500')}>
          {motivationLength} of {MOTIVATION_MAX} characters
        </p>
        {err('motivation')}
      </div>

      <fieldset data-testid="waitlist-feedback" aria-describedby={describedBy('feedback')}>
        <legend className="font-semibold text-ink-900">Would you be willing to share feedback during the pilot?</legend>
        <div className="mt-2 flex gap-2">
          {FEEDBACK.map((value) => (
            <label key={value} className={chip(feedback === value)}>
              <input
                type="radio"
                name="wl-feedback"
                className="sr-only"
                checked={feedback === value}
                aria-invalid={!!errors.feedback}
                onChange={() => setFeedback(value)}
              />
              {FEEDBACK_LABELS[value]}
            </label>
          ))}
        </div>
        {err('feedback')}
      </fieldset>

      {select('wl-heard', <>How did you hear about Splitpost? {optional}</>, heardVia, setHeardVia, HEARD_VIA.map((v) => [v, HEARD_VIA_LABELS[v]]))}

      {/* Honeypot: hidden from people and screen readers; bots fill it in. */}
      <div aria-hidden="true" className="absolute -left-[9999px] h-px w-px overflow-hidden">
        <label htmlFor="wl-website">Leave this field empty</label>
        <input id="wl-website" name="website" type="text" tabIndex={-1} autoComplete="off" value={website} onChange={(e) => setWebsite(e.target.value)} />
      </div>

      <div className="space-y-3">
        <label className="flex gap-3 text-ink-700">
          <input
            type="checkbox"
            checked={age}
            onChange={(e) => setAge(e.target.checked)}
            aria-invalid={!!errors.age}
            aria-describedby={describedBy('age')}
            className="mt-1 h-5 w-5 shrink-0 accent-brand-600"
          />
          <span>I'm 18 or older.</span>
        </label>
        {err('age')}
        <label className="flex gap-3 text-ink-700">
          <input
            type="checkbox"
            checked={consent}
            onChange={(e) => setConsent(e.target.checked)}
            aria-invalid={!!errors.consent}
            aria-describedby={describedBy('consent')}
            className="mt-1 h-5 w-5 shrink-0 accent-brand-600"
          />
          <span>
            I agree that Splitpost can store these details and email me about the pilot, as described in the{' '}
            <a href={config.noticeUrl} className="font-semibold text-brand-700 underline underline-offset-2">
              privacy notice
            </a>
            .
          </span>
        </label>
        {err('consent')}
      </div>

      <div>
        <div ref={box} data-testid="turnstile" />
        {err('check')}
      </div>

      <div aria-live="polite">
        {MESSAGES[outcome] && (
          <p data-testid="waitlist-message" role="alert" className="rounded-2xl bg-spark-50 px-4 py-3 text-sm font-medium text-ink-800 ring-1 ring-spark-200">
            {MESSAGES[outcome]}
          </p>
        )}
      </div>

      <div>
        <button type="submit" disabled={outcome === 'sending'} className={clsx(buttonClass('primary', 'lg'), 'w-full sm:w-auto')}>
          {outcome === 'sending' ? 'Joining…' : 'Join the Waitlist'}
        </button>
        <p className="mt-3 text-sm leading-relaxed text-ink-500">
          Joining the waitlist doesn't create an account or secure a place in the pilot. You can ask us to delete your details at any time by emailing {PRIVACY_CONTACT}.
        </p>
      </div>
    </form>
  )
}
