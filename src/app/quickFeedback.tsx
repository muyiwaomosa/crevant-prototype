import clsx from 'clsx'
import { useCallback, useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Check, ChevronRight, Flag, Inbox, Lightbulb, MessageCircle, Sparkles } from 'lucide-react'
import { EmptyState, buttonClass } from '../components/ui'
import { Message, Spinner } from '../public/auth/AuthUi'
import {
  AppApiError,
  LIMITS,
  messageFor,
  type FeedbackEntry,
  type FeedbackFeature,
  type FeedbackStatus,
  type Features,
  type MyFeedbackItem,
  type MyFeedbackRecognition,
  type QuickFeedbackType,
} from './api'
import { useAppApi, useMaybeMyProfile } from './AppApiContext'
import { BackButton } from './navigation'
import { loadFeatures, peekFeatures } from './onboarding'

/**
 * SP-UX-002 v1.3, stream S6 (04-TECHNICAL-IMPACT §8; baseline m08 Help Shape
 * Splitpost, m06 My Split, the My feedback screen of the prototype; AC-7.1,
 * AC-7.2-6). Rendered only while ux13_feedback is on: Quick Feedback with four
 * types, the member's own submissions with their statuses, and the founder's
 * duplicate link. The recognition wording and the founder's award appear only
 * while feedback_recognition is also on (Rewards Rules 1.5-interim, not yet
 * published). The database enforces all of it; this file only presents it.
 */

/** The four types, their baseline labels, icons and placeholders. */
export const QUICK_TYPES: Array<{ value: QuickFeedbackType; label: string; placeholder: string; icon: ReactNode }> = [
  { value: 'feature', label: 'Feature suggestion', placeholder: 'What would you like Splitpost to do?', icon: <Lightbulb className="size-5" aria-hidden="true" /> },
  { value: 'experience', label: 'Experience idea', placeholder: 'What could feel simpler or nicer?', icon: <Sparkles className="size-5" aria-hidden="true" /> },
  { value: 'bug', label: 'Bug report', placeholder: 'What happened, and what did you expect?', icon: <Flag className="size-5" aria-hidden="true" /> },
  { value: 'general', label: 'General feedback', placeholder: 'Anything on your mind', icon: <MessageCircle className="size-5" aria-hidden="true" /> },
]
export const quickTypeLabel = (t: string) => QUICK_TYPES.find((x) => x.value === t)?.label ?? null

/** The SP-UX-002 v1.3 statuses, for the founder's inbox (20270126000000). */
export const UX13_STATUSES: Array<{ value: FeedbackStatus; label: string }> = [
  { value: 'accepted', label: 'Accepted' },
  { value: 'building', label: 'Being built' },
  { value: 'verified', label: 'Verified' },
  { value: 'recognised', label: 'Recognised' },
  { value: 'linked', label: 'Linked' },
]

/** The recognition amount of the rule (Rewards Rules 1.5-interim, section 1A); the server's rule decides. */
export const RECOGNITION_POINTS = 50

const toSwitches = (x: Features | null) => ({ quick: x?.ux13Feedback === true, recognition: x?.ux13Feedback === true && x?.feedbackRecognition === true })

/** The feedback switches; null while loading. */
export function useFeedbackSwitches(): { quick: boolean; recognition: boolean } | null {
  const api = useAppApi()
  const [f, setF] = useState<{ quick: boolean; recognition: boolean } | null>(() => {
    const known = peekFeatures(api)
    return known === undefined ? null : toSwitches(known)
  })
  useEffect(() => {
    let live = true
    loadFeatures(api).then(
      (x) => live && setF(toSwitches(x)),
      () => live && setF({ quick: false, recognition: false }),
    )
    return () => {
      live = false
    }
  }, [api])
  return f
}

function ScreenTitle({ title, parent }: { title: string; parent: string }) {
  return (
    <div className="-ml-2.5 mb-3 flex items-center gap-1">
      <BackButton parent={parent} />
      <h1 className="font-display text-title font-extrabold leading-tight text-ink-900">{title}</h1>
    </div>
  )
}

const newRequestId = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => Math.floor(Math.random() * 16).toString(16))

// ---------------------------------------------------------------------------
// Help Shape Splitpost (baseline m08).

export function QuickFeedbackPage({ feature, founder, recognition }: { feature: FeedbackFeature; founder: boolean; recognition: boolean }) {
  const api = useAppApi()
  const me = useMaybeMyProfile()
  const [type, setType] = useState<QuickFeedbackType>('feature')
  const [body, setBody] = useState('')
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const [sent, setSent] = useState(false)
  const requestId = useRef(newRequestId())
  const sending = useRef(false)
  const bodyId = useId()
  const problemId = useId()
  const successRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (sent) successRef.current?.focus()
  }, [sent])
  const length = [...body.trim()].length
  const firstName = me?.profile.displayName.trim().split(/\s+/)[0]

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (sending.current) return
    setProblem(null)
    if (length < LIMITS.feedbackMin) {
      setProblem('Add a few more words so the team can act on it.')
      return
    }
    if (length > LIMITS.feedbackMax) {
      setProblem(`Please keep it to ${LIMITS.feedbackMax.toLocaleString()} characters.`)
      return
    }
    sending.current = true
    setBusy(true)
    try {
      await api.sendFeedback({ category: type, feature, body: body.trim() }, requestId.current)
      requestId.current = newRequestId()
      setSent(true)
      setBody('')
    } catch (err) {
      setProblem(messageFor(err))
    } finally {
      sending.current = false
      setBusy(false)
    }
  }

  return (
    <section aria-label="Help Shape Splitpost" data-testid="quick-feedback">
      <ScreenTitle title="Help Shape Splitpost" parent="/app" />
      {founder && (
        <p className="mb-3">
          <Link to="/app/feedback/inbox" className="inline-flex items-center gap-1.5 text-sm font-semibold text-brand-700 underline underline-offset-2">
            <Inbox className="h-4 w-4" aria-hidden="true" /> Open the feedback inbox
          </Link>
        </p>
      )}
      {sent ? (
        <div ref={successRef} tabIndex={-1} role="status" className="flex flex-col items-center gap-2.5 px-6 py-10 text-center outline-none">
          <span className="grid size-14 place-items-center rounded-full bg-sp-secondary-tint text-sp-secondary-text">
            <Check className="size-[26px]" strokeWidth={2.4} aria-hidden="true" />
          </span>
          <span className="font-display text-xl font-extrabold text-brand-900">{firstName ? `Thanks, ${firstName}. We've got it.` : "Thanks. We've got it."}</span>
          <span className="max-w-[300px] text-sm leading-normal text-ink-700">
            {recognition
              ? 'You’ll see its progress in My feedback. If it becomes a verified improvement, you may be recognised.'
              : 'You’ll see its progress in My feedback.'}
          </span>
          <Link to="/app/feedback/mine" className={clsx(buttonClass('primary'), 'mt-1.5')}>
            Track it in My feedback
          </Link>
          <button type="button" onClick={() => setSent(false)} className="min-h-11 text-sm font-[650] text-brand-700">
            Send something else
          </button>
        </div>
      ) : (
        <form onSubmit={submit} noValidate className="flex flex-col gap-3.5" aria-describedby={problem ? problemId : undefined}>
          <p className="text-body leading-normal text-ink-700">Tell us what would make Splitpost better. The team reads every message.</p>
          <div role="radiogroup" aria-label="What kind of feedback?" className="grid grid-cols-2 gap-2">
            {QUICK_TYPES.map((t) => (
              <label
                key={t.value}
                className={clsx(
                  'flex min-h-[76px] cursor-pointer flex-col items-start justify-between gap-1.5 rounded-2xl border-[1.5px] px-3 py-2.5 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-brand-300',
                  type === t.value ? 'border-brand-600 bg-brand-50 text-brand-900' : 'border-hairline bg-white text-ink-800',
                )}
              >
                <input type="radio" name="quick-feedback-type" value={t.value} checked={type === t.value} onChange={() => setType(t.value)} className="sr-only" />
                {t.icon}
                <span className="text-sm font-[650]">{t.label}</span>
              </label>
            ))}
          </div>
          <div className="flex flex-col gap-1.5">
            <label htmlFor={bodyId} className="text-sm font-[650] text-ink-900">
              Your message
            </label>
            <textarea
              id={bodyId}
              value={body}
              rows={5}
              placeholder={QUICK_TYPES.find((t) => t.value === type)?.placeholder}
              aria-invalid={problem !== null ? true : undefined}
              aria-describedby={problem ? problemId : undefined}
              onChange={(e) => {
                setBody(e.target.value)
                setProblem(null)
              }}
              className={clsx(
                'block min-h-[120px] w-full resize-none rounded-[14px] border bg-white px-3.5 py-3 text-base leading-normal text-ink-900 outline-none placeholder:text-ink-400 focus:ring-2 focus:ring-brand-200',
                problem ? 'border-danger' : 'border-ink-200 focus:border-brand-500',
              )}
            />
            {problem && (
              <span id={problemId} role="alert" className="text-meta font-medium text-danger">
                {problem}
              </span>
            )}
          </div>
          <div className="flex flex-col gap-1.5 rounded-[14px] border border-hairline bg-white px-3.5 py-3 text-meta leading-normal text-ink-700" data-testid="quick-feedback-note">
            <span>Only the Splitpost team can see your feedback.</span>
            {recognition && (
              <span>
                If your idea becomes a verified improvement, you may be recognised with {RECOGNITION_POINTS} Connection Points. These are recognition points: they count your
                contribution and can't be redeemed. Nothing is given just for sending feedback.
              </span>
            )}
          </div>
          <button type="submit" disabled={busy} className={clsx(buttonClass('primary', 'lg'), 'w-full')}>
            {busy ? 'Sending…' : 'Send feedback'}
          </button>
          <Link to="/app/feedback/mine" className="grid min-h-11 place-items-center text-sm font-[650] text-brand-700">
            See my feedback
          </Link>
        </form>
      )}
    </section>
  )
}

// ---------------------------------------------------------------------------
// My feedback (the prototype's My feedback screen).

const STEPS = ['Submitted', 'In review', 'Accepted', 'Being built', 'Verified', 'Recognised']

type StatusView = { label: string; step: number; tone: 'progress' | 'done' | 'muted'; note: (recognition: boolean) => string }
const MEMBER_STATUS: Record<MyFeedbackItem['status'], StatusView> = {
  new: { label: 'Submitted', step: 1, tone: 'progress', note: () => 'Thanks. The team will review it soon.' },
  accepted: { label: 'Accepted', step: 3, tone: 'progress', note: () => 'The team plans to build this. We’ll update this when there’s news.' },
  building: { label: 'Being built', step: 4, tone: 'progress', note: () => 'The team is building this now.' },
  verified: { label: 'Verified', step: 5, tone: 'progress', note: () => 'Shipped and verified. Thank you.' },
  recognised: {
    label: 'Recognised',
    step: 6,
    tone: 'done',
    note: (r) =>
      r
        ? `Shipped and verified. Recognised with ${RECOGNITION_POINTS} Connection Points (recognition only, not redeemable). Thank you.`
        : 'Shipped and verified. Thank you.',
  },
  linked: {
    label: 'Linked',
    step: 1,
    tone: 'muted',
    note: (r) =>
      'Someone suggested this first, so we linked yours to the earlier idea.' + (r ? ' Recognition goes to the first verified submission.' : ''),
  },
  closed: { label: 'Closed', step: 1, tone: 'muted', note: () => 'Closed. Thank you for taking the time to tell us.' },
}
export function memberStatus(s: MyFeedbackItem['status']): StatusView {
  return MEMBER_STATUS[s] ?? MEMBER_STATUS.new
}

/** The member's own submissions (null: unavailable), and their recognition (null: off or unavailable). */
export function useMyFeedback(enabled: boolean): MyFeedbackItem[] | null | undefined {
  const api = useAppApi()
  const [items, setItems] = useState<MyFeedbackItem[] | null | undefined>(undefined)
  const load = useCallback(async () => {
    if (!api.myFeedback) return setItems(null)
    try {
      setItems(await api.myFeedback())
    } catch {
      setItems(null)
    }
  }, [api])
  useEffect(() => {
    if (enabled) void load()
  }, [enabled, load])
  return items
}
export function useMyFeedbackRecognition(enabled: boolean): MyFeedbackRecognition | null {
  const api = useAppApi()
  const [r, setR] = useState<MyFeedbackRecognition | null>(null)
  useEffect(() => {
    let live = true
    if (enabled && api.myFeedbackRecognition)
      api.myFeedbackRecognition().then(
        (x) => live && setR(x),
        () => live && setR(null),
      )
    return () => {
      live = false
    }
  }, [api, enabled])
  return r
}

export function MyFeedbackPage() {
  const switches = useFeedbackSwitches()
  const items = useMyFeedback(switches?.quick === true)
  if (switches === null || (switches.quick && items === undefined)) return <Spinner label="Loading…" />
  if (!switches.quick || items === null)
    return (
      <EmptyState
        icon={<Inbox className="h-7 w-7" />}
        title="This page isn't available"
        body="It may have been moved, or the link may be wrong."
        action={
          <Link to="/app" className={buttonClass('primary')}>
            Back to your feed
          </Link>
        }
      />
    )
  const recognition = switches.recognition
  const steps = recognition ? STEPS : STEPS.slice(0, 5)
  return (
    <section aria-label="My feedback" data-testid="my-feedback">
      <ScreenTitle title="My feedback" parent="/app/feedback" />
      {items!.length === 0 ? (
        <EmptyState
          icon={<Lightbulb className="h-7 w-7" />}
          title="No feedback yet"
          body="What you send through Help Shape Splitpost shows here, with its progress."
          action={
            <Link to="/app/feedback" className={buttonClass('primary')}>
              Help Shape Splitpost
            </Link>
          }
        />
      ) : (
        <ul className="flex flex-col gap-3" aria-label="Your feedback, newest first">
          {items!.map((f) => {
            const s = memberStatus(f.status)
            return (
              <li key={f.id} className="flex flex-col gap-2.5 rounded-[22px] border border-hairline bg-white p-3.5" data-testid="my-feedback-item">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 flex-col gap-0.5">
                    <span className="text-micro font-semibold uppercase tracking-[0.04em] text-ink-600">
                      {quickTypeLabel(f.type) ?? f.type} · {new Date(f.createdAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
                    </span>
                    <span className="line-clamp-2 break-words text-body font-[650] leading-snug text-ink-900">{f.body}</span>
                  </div>
                  <span
                    className={clsx(
                      'shrink-0 rounded-full px-2.5 py-1 text-xs font-[650]',
                      s.tone === 'done' ? 'bg-success-tint text-success' : s.tone === 'muted' ? 'bg-ink-100 text-ink-700' : 'bg-brand-50 text-brand-800',
                    )}
                  >
                    {s.label}
                  </span>
                </div>
                <ol aria-label="Progress" className="flex gap-1">
                  {steps.map((label, i) => (
                    <li
                      key={label}
                      title={label}
                      className={clsx('h-1.5 flex-1 rounded-full', i < s.step ? (s.tone === 'done' ? 'bg-success' : 'bg-brand-600') : 'bg-hairline')}
                    >
                      <span className="sr-only">
                        {label} {i < s.step ? 'done' : 'not yet'}
                      </span>
                    </li>
                  ))}
                </ol>
                <span className="text-meta leading-snug text-ink-700">{s.note(recognition)}</span>
              </li>
            )
          })}
        </ul>
      )}
      <p className="mt-3 text-xs leading-normal text-ink-600">
        {recognition
          ? "Steps: submitted, in review, accepted, being built, verified, recognised. Recognition is approved by the founder and recorded before it's issued."
          : 'Steps: submitted, in review, accepted, being built, verified.'}
      </p>
    </section>
  )
}

/** My Split's My feedback entry (baseline m06), while ux13_feedback is on. */
export function MyFeedbackEntry() {
  const switches = useFeedbackSwitches()
  const items = useMyFeedback(switches?.quick === true)
  if (!switches?.quick || !items) return null
  const recognised = items.filter((f) => f.status === 'recognised').length
  const line = `${items.length} ${items.length === 1 ? 'idea' : 'ideas'}` + (switches.recognition ? ` · ${recognised} recognised` : '')
  return (
    <Link
      to="/app/feedback/mine"
      className="flex items-center gap-3 rounded-[22px] border border-hairline bg-white p-3.5 text-left hover:bg-ink-50"
      data-testid="split-my-feedback"
    >
      <span className="grid size-11 shrink-0 place-items-center rounded-[14px] bg-brand-50 text-brand-800">
        <Lightbulb className="size-[22px]" aria-hidden="true" />
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="text-body font-[650] text-ink-900">My feedback</span>
        <span className="text-meta text-ink-600">{line}</span>
      </span>
      <ChevronRight className="size-[18px] text-ink-500" aria-hidden="true" />
    </Link>
  )
}

/** The note under Recognized in My Split (baseline m06): only while feedback_recognition is on and something stands. */
export function RecognitionNote({ recognition }: { recognition: MyFeedbackRecognition | null }) {
  if (!recognition || recognition.points <= 0) return null
  return (
    <div className="mt-3 flex items-center gap-2 rounded-[14px] border border-hairline px-3 py-2.5 text-meta leading-snug text-ink-800" data-testid="split-recognition-note">
      <Lightbulb className="size-4 shrink-0 text-sp-secondary-text" aria-hidden="true" />
      <span>
        Recognized includes <strong className="font-[650]">{recognition.points.toLocaleString('en-US')} for feedback that shipped</strong>. Recognition points can't be redeemed.
      </span>
    </div>
  )
}

// ---------------------------------------------------------------------------
// The founder's tools on a submission: the duplicate link (ux13_feedback) and recognition (feedback_recognition).

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i

export function FounderFeedbackTools({ entry, recognition, onChanged }: { entry: FeedbackEntry; recognition: boolean; onChanged: () => Promise<void> }) {
  const api = useAppApi()
  const earlierId = useId()
  const reasonId = useId()
  const [earlier, setEarlier] = useState('')
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState<'link' | 'award' | 'reverse' | null>(null)
  const [done, setDone] = useState<string | null>(null)
  const [error, setError] = useState<unknown>(null)

  async function run(kind: 'link' | 'award' | 'reverse', action: () => Promise<void>, message: string) {
    setBusy(kind)
    setError(null)
    setDone(null)
    try {
      await action()
      setDone(message)
      setEarlier('')
      setReason('')
      await onChanged()
    } catch (err) {
      setError(err)
    } finally {
      setBusy(null)
    }
  }
  function link(ev: FormEvent) {
    ev.preventDefault()
    const id = earlier.match(UUID)?.[0]
    if (!id || !api.founderLinkFeedback) {
      setDone(null)
      setError(new AppApiError('invalid_request'))
      return
    }
    void run('link', () => api.founderLinkFeedback!(entry.id, id), 'Linked to the earlier submission.')
  }
  function recognise(ev: FormEvent) {
    ev.preventDefault()
    if (reason.trim().length < 3) return setError(new AppApiError('reason_required'))
    if (entry.status === 'recognised') {
      if (api.founderReverseFeedbackRecognition) void run('reverse', () => api.founderReverseFeedbackRecognition!(entry.id, reason.trim()), 'Recognition reversed.')
    } else if (api.founderRecogniseFeedback) {
      void run('award', () => api.founderRecogniseFeedback!(entry.id, reason.trim()), `Recognised with ${RECOGNITION_POINTS} recognition points.`)
    }
  }

  return (
    <div className="space-y-5" data-testid="founder-feedback-tools">
      {entry.status !== 'linked' && entry.status !== 'recognised' && (
        <form onSubmit={link} noValidate>
          <label htmlFor={earlierId} className="block text-sm font-semibold text-ink-800">
            Duplicate of an earlier submission
          </label>
          <p className="mt-0.5 text-sm text-ink-500">Paste the earlier submission's link from the inbox. This one is then shown to the member as linked.</p>
          <div className="mt-1.5 flex flex-wrap gap-2">
            <input
              id={earlierId}
              value={earlier}
              onChange={(ev) => setEarlier(ev.target.value)}
              className="min-h-11 min-w-[200px] flex-1 rounded-xl border border-ink-200 bg-white px-3 text-body text-ink-900 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-200"
            />
            <button type="submit" disabled={busy !== null} className={buttonClass('secondary')}>
              {busy === 'link' ? 'Linking…' : 'Link as duplicate'}
            </button>
          </div>
        </form>
      )}
      {recognition && (entry.status === 'verified' || entry.status === 'recognised') && (
        <form onSubmit={recognise} noValidate>
          <label htmlFor={reasonId} className="block text-sm font-semibold text-ink-800">
            {entry.status === 'recognised' ? 'Reverse the recognition' : 'Recognise this verified submission'}
          </label>
          <p className="mt-0.5 text-sm text-ink-500">
            {entry.status === 'recognised'
              ? 'The points are reversed with a reversal entry; the award and its reason are kept.'
              : `${RECOGNITION_POINTS} recognition points: they count the member's contribution and can't be redeemed. At most one a month and three in the pilot for each member. Recorded with your reason.`}
          </p>
          <textarea
            id={reasonId}
            value={reason}
            rows={2}
            placeholder="Reason"
            onChange={(ev) => setReason(ev.target.value)}
            className="mt-1.5 block w-full resize-y rounded-2xl border border-ink-200 bg-white px-4 py-3 text-base text-ink-900 outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-200"
          />
          <button type="submit" disabled={busy !== null} className={clsx(buttonClass(entry.status === 'recognised' ? 'secondary' : 'primary'), 'mt-2')}>
            {busy === 'award' ? 'Recognising…' : busy === 'reverse' ? 'Reversing…' : entry.status === 'recognised' ? 'Reverse recognition' : 'Recognise'}
          </button>
        </form>
      )}
      {done && <Message tone="success">{done}</Message>}
      {error !== null && <Message tone="error">{messageFor(error)}</Message>}
    </div>
  )
}
