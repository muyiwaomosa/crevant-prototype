// SP-PRODUCT-005A: the founder's pilot recruitment dashboard inside Control Center's waitlist panel (founder decisions
// of Dec 18, 2026; docs/sp-product-005/WAITLIST-DESIGN.md). Founder only (the panel is reached only by the founder,
// and every number comes from founder-only database functions). It shows counts and the founder's own review
// copies; it selects nobody. Pure helpers: src/app/waitlistRecruitment.ts.
import type { ReactNode } from 'react'
import type { WaitlistApplicant, WaitlistInvitationCounts } from './api'
import {
  AUDIENCE_LABELS,
  AUDIENCE_ORDER,
  CREATOR_TARGET,
  FREQUENCY_LABELS,
  HEARD_VIA_LABELS,
  MEMBERS_PER_CREATOR,
  PARTICIPATION_LABELS,
  STATUS_LABELS,
  cohortProgress,
  creatorTier,
  ranked,
  rate,
  type ApplicantFilter,
  type Counts,
  type RecruitmentStatus,
  type WaitlistRecruitment,
} from './waitlistRecruitment'

const INTEREST_LABELS: Record<string, string> = {
  food: 'Food', money: 'Money', tech: 'Tech', learning: 'Learning', music: 'Music', film: 'Film & TV', comedy: 'Comedy', gaming: 'Gaming', art: 'Art & design',
  style: 'Fashion & beauty', books: 'Books', fitness: 'Fitness', sports: 'Sports', wellness: 'Wellness', travel: 'Travel', family: 'Family',
}
const FEEDBACK_LABELS: Record<string, string> = { yes: 'Yes', maybe: 'Maybe', no: 'No' }

function countryName(code: string): string {
  try {
    return new Intl.DisplayNames(['en'], { type: 'region' }).of(code) ?? code
  } catch {
    return code
  }
}

const pct = (n: number | null) => (n === null ? 'none yet' : `${n}%`)

function Tile({ label, value, hint }: { label: string; value: ReactNode; hint?: string }) {
  return (
    <div className="rounded-xl bg-paper px-3 py-2">
      <dt className="text-caption text-ink-600">{label}</dt>
      <dd className="font-semibold text-ink-900">{value}</dd>
      {hint && <dd className="text-caption text-ink-500">{hint}</dd>}
    </div>
  )
}

/** One distribution as a labelled list of bars (counts and shares; readable without colour). */
function Distribution({ title, counts, labels, order, testId }: { title: string; counts: Counts; labels?: (k: string) => string; order?: string[]; testId: string }) {
  const rows = ranked(counts, 8, order)
  const total = Object.values(counts).reduce((s, n) => s + n, 0)
  return (
    <section className="rounded-xl bg-paper px-3 py-2" data-testid={testId} aria-label={title}>
      <h5 className="text-caption font-semibold text-ink-700">{title}</h5>
      {rows.length === 0 ? (
        <p className="text-caption text-ink-500">None yet</p>
      ) : (
        <ul className="mt-1 space-y-1">
          {rows.map(([k, n]) => {
            const share = rate(n, total) ?? 0
            const label = k === '__other' ? 'Other' : labels ? labels(k) : k
            return (
              <li key={k} className="text-caption text-ink-800">
                <span className="flex justify-between gap-2">
                  <span className="truncate">{label}</span>
                  <span className="shrink-0 tabular-nums">
                    {n} · {share}%
                  </span>
                </span>
                <span aria-hidden="true" className="mt-0.5 block h-1.5 rounded-full bg-ink-100">
                  <span className="block h-1.5 rounded-full bg-brand-600" style={{ width: `${share}%` }} />
                </span>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}

/** The waitlist-wide counts, the cohort being assembled and the invitation funnel. */
export function RecruitmentDashboard({ recruitment, invitations }: { recruitment: WaitlistRecruitment; invitations: WaitlistInvitationCounts }) {
  const w = recruitment.waitlist
  const p = cohortProgress(recruitment)
  const invitedTotal = Object.values(p.invited).reduce((s, n) => s + n, 0)
  const acceptedTotal = Object.values(p.accepted).reduce((s, n) => s + n, 0)
  const creatorsMet = p.shortlistedCreators >= CREATOR_TARGET.min
  return (
    <div className="space-y-3" data-testid="recruitment-dashboard">
      <h3 className="pt-2 font-semibold text-ink-900">Pilot recruitment</h3>
      <p className="text-meta text-ink-600">
        Counts only. The answers are for choosing the pilot cohorts by hand: nobody is selected, ranked or turned away automatically, and everyone who joins
        gets the same membership.
      </p>

      <h4 className="text-body font-semibold text-ink-800">Cohort being assembled</h4>
      <dl className="grid grid-cols-2 gap-2 text-body sm:grid-cols-4" data-testid="recruitment-cohort">
        <Tile
          label={`Creators shortlisted (aim ${CREATOR_TARGET.min} to ${CREATOR_TARGET.max})`}
          value={p.shortlistedCreators}
          hint={creatorsMet ? (p.shortlistedCreators > CREATOR_TARGET.max ? 'Above the aim' : 'Within the aim') : `${CREATOR_TARGET.min - p.shortlistedCreators} more to reach the aim`}
        />
        <Tile label="Emerging (under 10,000)" value={p.emerging} />
        <Tile label="Established (10,000 or more)" value={p.established} />
        <Tile label="Audience size not given" value={p.unknownSize} />
        <Tile label="Members shortlisted" value={p.shortlistedMembers} hint={`About ${MEMBERS_PER_CREATOR} per creator: ${p.membersWanted}`} />
        <Tile label="Invited from the waitlist" value={invitedTotal} />
        <Tile label="Accepted" value={acceptedTotal} hint={`Acceptance ${pct(rate(acceptedTotal, invitedTotal))}`} />
        <Tile label="Delivered then accepted" value={pct(rate(invitations.accepted, invitations.delivered))} />
      </dl>

      <h4 className="text-body font-semibold text-ink-800">Whole waitlist</h4>
      {!w ? (
        <p className="text-meta text-ink-600" data-testid="recruitment-not-read">
          Not read yet. Use Read answers and counts to see the whole waitlist (counts only).
        </p>
      ) : (
        <>
          <p className="text-meta text-ink-600">As read {recruitment.waitlistAt ? new Date(recruitment.waitlistAt).toLocaleString() : 'earlier'}.</p>
          <dl className="grid grid-cols-2 gap-2 text-body sm:grid-cols-4" data-testid="recruitment-totals">
            <Tile label="Applications" value={w.total} />
            <Tile label="Pending verification" value={w.pendingVerification} />
            <Tile label="Verified" value={w.verified} hint={`${pct(rate(w.verified, w.total))} of all`} />
            <Tile label="Verified, earlier form" value={w.verifiedLegacy} />
            <Tile label="Waiting to be imported" value={w.awaitingReview} />
            <Tile label="Invited" value={w.invited} hint={`Invitation rate ${pct(rate(w.invited, w.verified))} of verified`} />
            <Tile label="Declined" value={w.declined} />
            <Tile label="Through a creator's link" value={w.fromCreatorLinks} />
          </dl>
          <p className="text-caption text-ink-500">The breakdowns below count verified applicants only.</p>
          <div className="grid gap-2 sm:grid-cols-2">
            <Distribution testId="recruitment-participation" title="How they see themselves using Splitpost" counts={w.participation} labels={(k) => PARTICIPATION_LABELS[k] ?? k} />
            <Distribution testId="recruitment-audience" title="Creator audience size" counts={w.audienceSize} labels={(k) => AUDIENCE_LABELS[k] ?? k} order={AUDIENCE_ORDER} />
            <Distribution testId="recruitment-country" title="Country (self-declared)" counts={w.country} labels={countryName} />
            <Distribution testId="recruitment-interests" title="Content interests" counts={w.contentInterests} labels={(k) => INTEREST_LABELS[k] ?? k} />
            <Distribution testId="recruitment-frequency" title="Publishing frequency" counts={w.publishingFrequency} labels={(k) => FREQUENCY_LABELS[k] ?? k} />
            <Distribution testId="recruitment-platform" title="Primary platform" counts={w.platform} />
            <Distribution testId="recruitment-source" title="Source (?src)" counts={w.source} />
            <Distribution testId="recruitment-heard" title="How they heard about Splitpost" counts={w.heardVia} labels={(k) => HEARD_VIA_LABELS[k] ?? k} />
            <Distribution testId="recruitment-feedback" title="Willing to give feedback" counts={w.feedbackWilling} labels={(k) => FEEDBACK_LABELS[k] ?? k} />
          </div>
        </>
      )}
    </div>
  )
}

const control = 'mt-1 block min-h-11 w-full rounded-xl border border-ink-200 bg-white px-3 text-base text-ink-900'

/** Filters for the applicants under review. */
export function ApplicantFilters({ value, onChange, countries, shown, total }: { value: ApplicantFilter; onChange: (f: ApplicantFilter) => void; countries: string[]; shown: number; total: number }) {
  const set = <K extends keyof ApplicantFilter>(k: K, v: ApplicantFilter[K]) => onChange({ ...value, [k]: v })
  const sel = (k: Exclude<keyof ApplicantFilter, 'search'>, label: string, options: Array<[string, string]>) => (
    <label className="text-sm font-semibold text-ink-800">
      {label}
      <select value={value[k]} onChange={(e) => set(k, e.target.value as never)} className={control}>
        <option value="all">All</option>
        {options.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </select>
    </label>
  )
  const statuses: RecruitmentStatus[] = ['under_review', 'shortlisted', 'deferred', 'declined']
  return (
    <div className="space-y-2" data-testid="waitlist-filters">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {sel('status', 'Status', statuses.map((s) => [s, STATUS_LABELS[s]]))}
        {sel('participation', 'Participation', Object.entries(PARTICIPATION_LABELS))}
        {sel('tier', 'Creator size', [['emerging', 'Emerging (under 10,000)'], ['established', 'Established (10,000 or more)']])}
        {sel('country', 'Country', countries.map((c) => [c, countryName(c)]))}
        {sel('interest', 'Interest', Object.entries(INTEREST_LABELS))}
        {sel('feedback', 'Feedback', Object.entries(FEEDBACK_LABELS))}
        <label className="col-span-2 text-sm font-semibold text-ink-800">
          Search email or motivation
          <input type="search" value={value.search} onChange={(e) => set('search', e.target.value)} className={control} />
        </label>
      </div>
      <p className="text-meta text-ink-600" aria-live="polite">
        Showing {shown} of {total}
      </p>
    </div>
  )
}

/** The application answers of one applicant under review (nothing for an entry made with the earlier form). */
export function ApplicantAnswers({ a }: { a: WaitlistApplicant }) {
  if (!a.participation) {
    return a.detailsAt ? null : <p className="text-caption text-ink-500">Application answers not read yet, or an earlier form.</p>
  }
  const tier = creatorTier(a.audienceSize ?? null)
  const facts = [
    PARTICIPATION_LABELS[a.participation] ?? a.participation,
    a.country && countryName(a.country),
    a.audienceSize && `${AUDIENCE_LABELS[a.audienceSize] ?? a.audienceSize}${tier ? ` (${tier})` : ''}`,
    a.publishingFrequency && (FREQUENCY_LABELS[a.publishingFrequency] ?? a.publishingFrequency),
    a.feedbackWilling && `feedback: ${FEEDBACK_LABELS[a.feedbackWilling] ?? a.feedbackWilling}`,
    a.heardVia && `heard via ${HEARD_VIA_LABELS[a.heardVia] ?? a.heardVia}`,
  ].filter(Boolean)
  return (
    <div className="mt-1 space-y-1" data-testid="waitlist-answers">
      <p className="text-meta text-ink-700">{facts.join(' · ')}</p>
      {(a.contentInterests ?? []).length > 0 && (
        <p className="text-caption text-ink-600">Interests: {(a.contentInterests ?? []).map((i) => INTEREST_LABELS[i] ?? i).join(', ')}</p>
      )}
      {a.motivation && (
        <blockquote className="border-l-2 border-ink-200 pl-2 text-body text-ink-800">
          {/* Plain text, rendered as text (React escapes it); never HTML. */}
          {a.motivation}
        </blockquote>
      )}
      {a.creatorProfileUrl && (
        <a href={a.creatorProfileUrl} target="_blank" rel="noopener noreferrer nofollow" referrerPolicy="no-referrer" className="break-all text-meta underline">
          {a.creatorProfileUrl}
        </a>
      )}
    </div>
  )
}
