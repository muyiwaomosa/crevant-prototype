import { createContext, useCallback, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Sparkles, UserPlus, X } from 'lucide-react'
import { Card, buttonClass } from '../components/ui'
import { AppApiProvider, useAppApi, useMaybeMyProfile } from './AppApiContext'
import { useConnection } from './connection'
import { useTour } from './tour'
import type { AppApi, ReferralVisibility } from './api'

/**
 * SP-ACT-001 R2.8: contextual education, each moment shown once per account and dismissible:
 *
 *   * the first follow: what following does, and how a Clique differs, with Your Clique as the next step;
 *   * the first points: points in early access are simulated, have no monetary value and cannot be redeemed
 *     (founder decision D12; no promise of converting balances);
 *   * one "welcome back" line on Home, the first time the member comes back on a later day.
 *
 * Where it is kept: on this device, per account (localStorage, `splitpost.education.<account id>`). The account's
 * milestone record (social.member_milestones, app_mark_milestone) accepts only the welcome and tour kinds, so using
 * it would need a database change; a member on a second device may see a moment once more there.
 *
 * Never a modal: the moments are a non-modal panel that leaves the page usable (no focus trap, focus is not moved),
 * announced politely, closed with its button or Escape. Nothing shows while the tour is open: its sandbox answers
 * follows locally, and they never reach the wrapper below.
 */

export type EducationMoment = 'first_follow' | 'first_points' | 'welcome_back'
type Stored = { v: 1; firstDay?: string; seen: Partial<Record<EducationMoment, string>> }

const key = (id: string) => `splitpost.education.${id}`

/** The local calendar day, so "a later day" means the member's own day. */
export function localDay(d: Date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

export function readEducation(id: string): Stored {
  try {
    const v = JSON.parse(window.localStorage.getItem(key(id)) ?? 'null') as Partial<Stored> | null
    if (v && v.v === 1 && v.seen && typeof v.seen === 'object') return { v: 1, firstDay: typeof v.firstDay === 'string' ? v.firstDay : undefined, seen: { ...v.seen } }
  } catch {
    // Unreadable: start again (at worst a moment shows once more).
  }
  return { v: 1, seen: {} }
}

function writeEducation(id: string, s: Stored) {
  try {
    window.localStorage.setItem(key(id), JSON.stringify(s))
  } catch {
    // Storage unavailable: kept for this visit only.
  }
}

/**
 * SP-PRODUCT-005E (guide_v2): the one seen-state store for every first-use explanation and milestone celebration, so
 * nothing shows twice. The same record as the moments above (`splitpost.education.<account id>`, its `seen` map), under
 * the guide's own keys (`guide.*`): a moment's key is never reused. Each write reads the record again first, so the
 * moments and the guide never overwrite each other's entries.
 */
const firstUseListeners = new Set<() => void>()

export function firstUseSeen(id: string, item: string): boolean {
  return !!(readEducation(id).seen as Record<string, string | undefined>)[item]
}

export function markFirstUseSeen(id: string, item: string) {
  const s = readEducation(id)
  const seen = s.seen as Record<string, string | undefined>
  if (seen[item]) return
  writeEducation(id, { ...s, seen: { ...s.seen, [item]: new Date().toISOString() } as Stored['seen'] })
  for (const fn of firstUseListeners) fn()
}

/** Called whenever an entry is added (one tip on one card, the next card hears it at once). */
export function onFirstUseChange(fn: () => void): () => void {
  firstUseListeners.add(fn)
  return () => {
    firstUseListeners.delete(fn)
  }
}

type Education = {
  seen: (m: EducationMoment) => boolean
  markSeen: (m: EducationMoment) => void
  /** A follow succeeded this visit (outside the tour). */
  followed: boolean
  /** The member's first day on this device was before today. */
  returning: boolean
}
const EducationCtx = createContext<Education | null>(null)

/** The education state, or null outside the members area (moments then never show). */
export function useEducation(): Education | null {
  return useContext(EducationCtx)
}

/** The API with one addition: a follow that succeeds is noted, so the first-follow moment can show. */
export function noteFollows(api: AppApi, onFollow: () => void): AppApi {
  return new Proxy(api, {
    get(target, prop, receiver) {
      const value = Reflect.get(target, prop, receiver)
      if (prop !== 'follow' || typeof value !== 'function') return value
      return async (...args: unknown[]) => {
        const r = await (value as (...a: unknown[]) => Promise<unknown>).apply(target, args)
        onFollow()
        return r
      }
    },
  })
}

/**
 * Wraps the members area, outside the tour's sandbox (MemberArea.tsx), so only real follows are noted.
 * Inside ProfileProvider: the record is per account.
 */
export function EducationProvider({ children }: { children: ReactNode }) {
  const api = useAppApi()
  const id = useMaybeMyProfile()?.profile.id
  const [state, setState] = useState<Stored>(() => (id ? readEducation(id) : { v: 1, seen: {} }))
  const [followed, setFollowed] = useState(false)
  // The first visit on this device is recorded once; "returning" is decided once per visit.
  const [returning] = useState(() => {
    if (!id) return false
    const s = readEducation(id)
    const today = localDay()
    if (!s.firstDay) {
      writeEducation(id, { ...s, firstDay: today })
      return false
    }
    return s.firstDay < today
  })
  useEffect(() => {
    if (id) setState(readEducation(id))
  }, [id])
  const markSeen = useCallback(
    (m: EducationMoment) => {
      if (!id) return
      const s = readEducation(id)
      if (s.seen[m]) return
      const next: Stored = { ...s, seen: { ...s.seen, [m]: new Date().toISOString() } }
      writeEducation(id, next)
      setState(next)
    },
    [id],
  )
  const seen = useCallback((m: EducationMoment) => !!state.seen[m], [state])
  const wrapped = useMemo(() => noteFollows(api, () => setFollowed(true)), [api])
  const value = useMemo<Education>(() => ({ seen, markSeen, followed, returning }), [seen, markSeen, followed, returning])
  return (
    <EducationCtx.Provider value={value}>
      <AppApiProvider api={wrapped}>{children}</AppApiProvider>
    </EducationCtx.Provider>
  )
}

export const FIRST_FOLLOW_COPY = {
  title: 'You’re following someone new',
  follow: 'Following puts their new posts on your Home, newest first. Follow as many people as you like, and unfollow at any time.',
  clique:
    'Your Clique is different: it’s the smaller group of creators you choose to support most closely, and their posts come first. Following someone doesn’t add them to your Clique.',
  next: 'Choose your Clique',
} as const

/** Founder decision D12: exact wording; no promise of converting balances. */
export const FIRST_POINTS_COPY = {
  title: 'You’ve earned points',
  body: 'Early access points and earnings are simulated, have no monetary value and cannot be redeemed.',
  future: 'Future redemption is subject to eligibility requirements and applicable launch terms. Early access balances carry no promise of conversion.',
  next: 'See My Split',
} as const

/** The first-follow and first-points moments, one at a time (the first follow first). Mounted once in the members layout. */
export function EducationMoments() {
  const connection = useConnection()
  const tour = useTour()
  // Points confirmed by the server this visit (an action's award or a loyalty award), while rewards are not paused.
  const earned = !!connection && !connection.paused && connection.session > 0
  return <EducationMomentsView earned={earned} tourOpen={tour?.step != null} />
}

export function EducationMomentsView({ earned, tourOpen }: { earned: boolean; tourOpen: boolean }) {
  const edu = useEducation()
  const [open, setOpen] = useState<EducationMoment | null>(null)
  useEffect(() => {
    if (!edu || open !== null || tourOpen) return
    const next: EducationMoment | null =
      edu.followed && !edu.seen('first_follow') ? 'first_follow' : earned && !edu.seen('first_points') ? 'first_points' : null
    if (next === null) return
    // Shown once: recorded as it appears, so a reload or another tab never shows it again.
    edu.markSeen(next)
    setOpen(next)
  }, [edu, open, tourOpen, earned])
  const visible = !!edu && open !== null && !tourOpen
  const close = () => setOpen(null)
  return (
    <>
      {/* Always mounted, so the moment's title is announced politely when it appears. Focus is not moved. */}
      <p aria-live="polite" className="sr-only" data-testid="education-announce">
        {visible ? `${open === 'first_follow' ? FIRST_FOLLOW_COPY.title : FIRST_POINTS_COPY.title}. Press Escape to close.` : ''}
      </p>
      {visible && open !== null && <Moment which={open} onClose={close} />}
    </>
  )
}

function Moment({ which, onClose: close }: { which: EducationMoment; onClose: () => void }) {
  return which === 'first_follow' ? (
    <MomentPanel testId="education-first-follow" icon={<UserPlus className="h-5 w-5" aria-hidden="true" />} title={FIRST_FOLLOW_COPY.title} onClose={close}
      action={{ to: '/app/clique', label: FIRST_FOLLOW_COPY.next }}>
      <p>{FIRST_FOLLOW_COPY.follow}</p>
      <p className="mt-2">{FIRST_FOLLOW_COPY.clique}</p>
    </MomentPanel>
  ) : (
    <MomentPanel testId="education-first-points" icon={<Sparkles className="h-5 w-5" aria-hidden="true" />} title={FIRST_POINTS_COPY.title} onClose={close}
      action={{ to: '/app/split', label: FIRST_POINTS_COPY.next }}>
      <p>{FIRST_POINTS_COPY.body}</p>
      <p className="mt-2">{FIRST_POINTS_COPY.future}</p>
    </MomentPanel>
  )
}

/**
 * A non-modal panel above the phone's bar (left of the toasts from 900px): a labelled region, announced politely,
 * closed with its button or Escape from anywhere on the page. Focus stays where it is.
 */
function MomentPanel({
  testId,
  icon,
  title,
  children,
  action,
  onClose,
}: {
  testId: string
  icon: ReactNode
  title: string
  children: ReactNode
  action: { to: string; label: string }
  onClose: () => void
}) {
  const titleId = useId()
  const closeRef = useRef(onClose)
  closeRef.current = onClose
  // A layout effect, so Escape works from the same commit the panel appears in (a passive effect left a moment
  // where the panel showed but Escape did nothing).
  useLayoutEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented) closeRef.current()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])
  return (
    <section
      aria-labelledby={titleId}
      data-testid={testId}
      className="fixed inset-x-3 bottom-[calc(env(safe-area-inset-bottom)+92px)] z-50 desk:inset-x-auto desk:bottom-6 desk:left-[248px] desk:w-[360px]"
    >
      <Card className="p-4 shadow-lg">
        <div className="flex items-start gap-3">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-brand-50 text-brand-700">{icon}</span>
          <div className="min-w-0 flex-1">
            <h2 id={titleId} className="font-display text-subhead font-extrabold text-ink-900">
              {title}
            </h2>
            <div className="mt-1 text-meta leading-relaxed text-ink-700">{children}</div>
            <div className="mt-3 flex flex-wrap gap-2">
              <Link to={action.to} onClick={onClose} className={buttonClass('primary', 'sm')}>
                {action.label}
              </Link>
              <button type="button" onClick={onClose} className={buttonClass('secondary', 'sm')}>
                Got it
              </button>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={`Close: ${title}`}
            className="-mr-1 -mt-1 grid size-10 shrink-0 place-items-center rounded-full text-ink-600 hover:bg-ink-100 hover:text-ink-900"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </Card>
    </section>
  )
}

/** Home: one line, the first time the member comes back on a later day. Shown once; Dismiss hides it at once. */
export function WelcomeBackLine() {
  const edu = useEducation()
  const name = useMaybeMyProfile()?.profile.displayName
  const [shown, setShown] = useState<boolean | null>(null)
  useEffect(() => {
    if (!edu || shown !== null) return
    const show = edu.returning && !edu.seen('welcome_back')
    if (show) edu.markSeen('welcome_back')
    setShown(show)
  }, [edu, shown])
  if (!shown) return null
  const first = name?.trim().split(/\s+/)[0]
  return (
    <p className="mb-3 flex items-center gap-2 rounded-2xl bg-brand-50 px-4 py-2 text-body text-ink-900" data-testid="welcome-back">
      <span className="min-w-0 flex-1">
        {first ? `Welcome back, ${first}.` : 'Welcome back.'} Here’s what’s new from the people you follow.
      </span>
      <button
        type="button"
        onClick={() => setShown(false)}
        aria-label="Dismiss the welcome back message"
        className="grid size-10 shrink-0 place-items-center rounded-full text-ink-600 hover:bg-white hover:text-ink-900"
      >
        <X className="h-4 w-4" aria-hidden="true" />
      </button>
    </p>
  )
}

// ---------------------------------------------------------------------------
// R2.9: improved referral visibility (My Split, Referrals).

/** Who joined through the member's link and places left today; renders nothing before 20270123000000. */
export function ReferralVisibilityCard() {
  const api = useAppApi()
  const [v, setV] = useState<ReferralVisibility | null | undefined>(undefined)
  useEffect(() => {
    let live = true
    if (!api.myReferralVisibility) {
      setV(null)
      return
    }
    api.myReferralVisibility().then(
      (x) => live && setV(x),
      () => live && setV(null),
    )
    return () => {
      live = false
    }
  }, [api])
  if (!v) return null
  return (
    <div data-testid="referral-visibility">
      <Card className="p-5">
        <h3 className="font-display text-subhead font-extrabold text-ink-900">Joined through your link</h3>
        {v.joined.length === 0 ? (
          <p className="mt-2 text-meta text-ink-700" data-testid="referral-joined-none">
            Nobody has joined through your link yet.
          </p>
        ) : (
          <>
            <p className="mt-1 text-meta text-ink-600">
              {v.joinedCount === 1 ? '1 member' : `${v.joinedCount} members`}, newest first. Only display names are shown.
            </p>
            <ul className="mt-2 flex flex-wrap gap-2" aria-label="Members who joined through your link" data-testid="referral-joined">
              {v.joined.map((n, i) => (
                <li key={`${i}:${n}`} className="rounded-full bg-paper px-3 py-1 text-meta font-semibold text-ink-900">
                  {n}
                </li>
              ))}
              {v.joinedCount > v.joined.length && <li className="px-1 py-1 text-meta text-ink-600">and {v.joinedCount - v.joined.length} more</li>}
            </ul>
          </>
        )}
        <p className="mt-3 text-meta leading-relaxed text-ink-700" data-testid="referral-places" data-state={v.state}>
          {placesText(v)}
        </p>
      </Card>
    </div>
  )
}

/** The places line for each state (the registration check's own words where it has them). */
export function placesText(v: ReferralVisibility): string {
  switch (v.state) {
    case 'open': {
      const n = v.placesLeftToday ?? 0
      const base = `${n} ${n === 1 ? 'place' : 'places'} left on your link today (up to ${v.perLinkDaily} a day).`
      return v.sharedLimit ? `${base} Places across Splitpost are limited today, so fewer may be available.` : base
    }
    case 'referrer_limit':
      return `Your link has reached today's limit of ${v.perLinkDaily}. It opens again tomorrow.`
    case 'full':
      return 'Splitpost is full for today, so nobody can join through your link right now.'
    case 'paused':
      return 'Registration is paused right now, so nobody can join through your link.'
    case 'closed':
      return 'Splitpost is not open to new members yet, so nobody can join through your link.'
    case 'no_link':
      return 'Your personal link appears below once it is ready.'
  }
}
