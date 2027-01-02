/**
 * Control Center operations for the founder (20261211000000, 20261212000000):
 * registration and invitation links, operational switches, privacy
 * requests and official announcements (20261225000000). Every change goes through a founder-only database function that
 * checks and records it; these panels only call them.
 */
import { useEffect, useId, useState, type FormEvent } from 'react'
import { BadgeCheck, Check, Copy } from 'lucide-react'
import { Avatar, Card, buttonClass } from '../components/ui'
import { Message, Spinner } from '../public/auth/AuthUi'
import { messageFor, type FounderMemberRequest, type MembershipInterestReport, type ShadowReport, type FounderOfficial, type FounderOfficialPost, type OfficialAudience, type OfficialCohort, type FounderSwitches, type HomeMeasurementRow, type HomeMeasures, type HomeRecommendationsStatus, type InvitationLink, type RegistrationSettings, type SwitchFeature, type WaitlistBridgeResult, type WaitlistOverview, type WaitlistWaves } from './api'
import { useAppApi } from './AppApiContext'
import { PostComposer } from './media'
import { OFFICIAL_AVATAR } from './officialContext'
import { NO_FILTER, filterApplicants, type ApplicantFilter } from './waitlistRecruitment'
import { ApplicantAnswers, ApplicantFilters, RecruitmentDashboard } from './waitlistRecruitmentView'
import { ProgressFunnels, ShortlistView, WavesView } from './waitlistWavesView'

/** Sent by the video readiness panel (video.tsx) when a device test or the cap is saved. */
export const VIDEO_READINESS_EVENT = 'splitpost:video-readiness'

const input = 'mt-1 block min-h-11 w-full rounded-xl border border-ink-200 bg-white px-3 text-base text-ink-900'

function Panel({ title, children, testId }: { title: string; children: React.ReactNode; testId: string }) {
  return (
    <div data-testid={testId}>
      <Card className="p-5">
        <h2 className="font-display text-lg font-extrabold text-ink-900">{title}</h2>
        <div className="mt-3 space-y-3">{children}</div>
      </Card>
    </div>
  )
}

export function RegistrationPanel() {
  const api = useAppApi()
  const [s, setS] = useState<RegistrationSettings | null | undefined>(undefined)
  const [draft, setDraft] = useState<RegistrationSettings | null>(null)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const [saved, setSaved] = useState(false)
  const load = () =>
    api.founderRegistration().then(
      (x) => (setS(x), setDraft(x)),
      (e) => (setError(e), setS(null)),
    )
  useEffect(() => {
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api])
  if (s === undefined) return <Spinner label="Loading registration…" />
  if (!s || !draft) return error ? <Message tone="error">{messageFor(error)}</Message> : null
  async function save(e: FormEvent) {
    e.preventDefault()
    if (!draft) return
    setBusy(true)
    setError(null)
    setSaved(false)
    try {
      await api.founderSetRegistration(draft, reason || 'Control Center')
      setSaved(true)
      setReason('')
      await load()
    } catch (err) {
      setError(err)
    } finally {
      setBusy(false)
    }
  }
  const num = (k: 'totalCap' | 'dailyCap' | 'perReferrerDailyCap') => (e: React.ChangeEvent<HTMLInputElement>) =>
    setDraft((d) => (d ? { ...d, [k]: Math.max(0, Number(e.target.value) || 0) } : d))
  return (
    <Panel title="Registration" testId="registration-panel">
      <p className="text-body text-ink-700">
        {s.registeredTotal} registered, {s.registeredToday} today. Registration is <strong>{s.paused ? 'paused' : 'open'}</strong>; external access is{' '}
        <strong>{s.externalAccessApproved ? 'approved' : 'closed'}</strong>
        {s.externalAccessApproved ? '' : ' (only the release approval opens it)'}.
      </p>
      <form onSubmit={save} className="space-y-3">
        <label className="flex items-center gap-3 text-body font-semibold text-ink-900">
          <input type="checkbox" checked={!draft.paused} onChange={(e) => setDraft({ ...draft, paused: !e.target.checked })} className="h-5 w-5" />
          Accept new registrations through invitation and personal links
        </label>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <label className="text-sm font-semibold text-ink-800">
            Total limit
            <input type="number" min={0} value={draft.totalCap} onChange={num('totalCap')} className={input} />
          </label>
          <label className="text-sm font-semibold text-ink-800">
            Per day
            <input type="number" min={0} value={draft.dailyCap} onChange={num('dailyCap')} className={input} />
          </label>
          <label className="text-sm font-semibold text-ink-800">
            Per member's link per day
            <input type="number" min={0} value={draft.perReferrerDailyCap} onChange={num('perReferrerDailyCap')} className={input} />
          </label>
        </div>
        <label className="block text-sm font-semibold text-ink-800">
          Reason (recorded)
          <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} className={input} />
        </label>
        {error !== null && <Message tone="error">{messageFor(error)}</Message>}
        {saved && <Message tone="success">Saved and recorded.</Message>}
        <button type="submit" disabled={busy} className={buttonClass('primary', 'sm')}>
          {busy ? 'Saving…' : 'Save registration settings'}
        </button>
      </form>
    </Panel>
  )
}

export function InvitationLinksPanel() {
  const api = useAppApi()
  const [links, setLinks] = useState<InvitationLink[] | undefined>(undefined)
  const [creator, setCreator] = useState('')
  const [maxUses, setMaxUses] = useState('25')
  const [days, setDays] = useState('14')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const [copied, setCopied] = useState<string | null>(null)
  const load = () =>
    api.founderInvitationLinks().then(
      (l) => setLinks(l),
      (e) => (setError(e), setLinks([])),
    )
  useEffect(() => {
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api])
  const url = (code: string) => `${window.location.origin}/register/${code}`
  async function create(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      await api.founderCreateInvitationLink(maxUses.trim() ? Number(maxUses) : null, Number(days), creator)
      setCreator('')
      await load()
    } catch (err) {
      setError(err)
    } finally {
      setBusy(false)
    }
  }
  async function revoke(code: string) {
    setError(null)
    try {
      await api.founderRevokeInvitationLink(code)
      await load()
    } catch (err) {
      setError(err)
    }
  }
  async function copy(code: string) {
    try {
      await navigator.clipboard.writeText(url(code))
      setCopied(code)
      window.setTimeout(() => setCopied(null), 2500)
    } catch {
      setCopied(null)
    }
  }
  return (
    <Panel title="Invitation links" testId="invitation-links-panel">
      <p className="text-body text-ink-700">
        Everyone joins the same way. A link can name a creator, so the people they bring see who invited them and can follow them. Members also have their own
        personal link in My Split.
      </p>
      <form onSubmit={create} className="grid grid-cols-1 gap-3 sm:grid-cols-4">
        <label className="text-sm font-semibold text-ink-800 sm:col-span-2">
          Creator's username (optional)
          <input value={creator} onChange={(e) => setCreator(e.target.value)} placeholder="cara" className={input} />
        </label>
        <label className="text-sm font-semibold text-ink-800">
          People who can join
          <input type="number" min={1} value={maxUses} onChange={(e) => setMaxUses(e.target.value)} className={input} />
        </label>
        <label className="text-sm font-semibold text-ink-800">
          Days it lasts
          <input type="number" min={1} max={366} value={days} onChange={(e) => setDays(e.target.value)} className={input} />
        </label>
        <button type="submit" disabled={busy} className={`${buttonClass('primary', 'sm')} sm:col-span-4 sm:justify-self-start`}>
          {busy ? 'Creating…' : 'Create link'}
        </button>
      </form>
      {error !== null && <Message tone="error">{messageFor(error)}</Message>}
      {links === undefined && <Spinner label="Loading links…" />}
      {links && links.length === 0 && <p className="text-body text-ink-600">No invitation links yet.</p>}
      {links && links.length > 0 && (
        <ul className="space-y-2">
          {links.map((l) => {
            const ended = !!l.revokedAt || (l.expiresAt !== null && Date.parse(l.expiresAt) < Date.now()) || (l.maxUses !== null && l.uses >= l.maxUses)
            return (
              <li key={l.code} className="rounded-2xl bg-paper px-4 py-3">
                <p className="font-semibold text-ink-900">
                  {l.creatorUsername ? `For @${l.creatorUsername}` : 'General invitation'}
                  {ended && <span className="ml-2 text-meta font-semibold text-ink-500">{l.revokedAt ? 'Stopped' : 'Ended'}</span>}
                </p>
                <p className="text-meta text-ink-600">
                  {l.registered} joined · {l.uses}
                  {l.maxUses !== null ? ` of ${l.maxUses}` : ''} used{l.expiresAt ? ` · until ${new Date(l.expiresAt).toLocaleDateString()}` : ''}
                </p>
                {!ended && (
                  <div className="mt-2 flex flex-wrap gap-2">
                    <button type="button" onClick={() => void copy(l.code)} className={buttonClass('secondary', 'sm')}>
                      {copied === l.code ? <Check className="h-4 w-4" aria-hidden="true" /> : <Copy className="h-4 w-4" aria-hidden="true" />}{' '}
                      {copied === l.code ? 'Copied' : 'Copy link'}
                    </button>
                    <button type="button" onClick={() => void revoke(l.code)} className={buttonClass('ghost', 'sm')}>
                      Stop this link
                    </button>
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </Panel>
  )
}

const REACH_STATE: Record<HomeRecommendationsStatus['reach'][number]['state'], string> = {
  insufficient_data: 'Not enough data yet',
  normal: 'Normal',
  warning: 'Warning',
  confirmed_deterioration: 'Confirmed deterioration',
}
const ALERT_KIND: Record<string, string> = {
  coverage: 'Coverage',
  failsafe: 'Fail-safe',
  reach_confirmed: 'Reach confirmed lower',
  reach_warning: 'Reach warning',
}
const when = (iso: string) => (iso && !Number.isNaN(Date.parse(iso)) ? new Date(iso).toLocaleString() : 'unknown time')
const minimumName = (name: string) => {
  const t = name.replace(/[._]/g, ' ')
  return t.charAt(0).toUpperCase() + t.slice(1)
}

/**
 * SP-PRODUCT-003 v3.1 Package A: non-binding membership interest (app_founder_membership_interest). Genuine activity
 * only; interest, never revenue: the hypothetical monthly total is what members said, not money. Renders nothing where
 * the function is missing.
 */
export function MembershipInterestPanel() {
  const api = useAppApi()
  const [r, setR] = useState<MembershipInterestReport | null | undefined>(undefined)
  const [error, setError] = useState<unknown>(null)
  useEffect(() => {
    if (!api.founderMembershipInterest) return setR(null)
    api.founderMembershipInterest().then(
      (x) => setR(x),
      (e) => (setError(e), setR(null)),
    )
  }, [api])
  if (r === undefined) return <Spinner label="Loading membership interest…" />
  if (!r) return error ? <Message tone="error">{messageFor(error)}</Message> : null
  const steps: Array<[string, string]> = [
    ['opened', 'Opened the dialog'],
    ['amount_selected', 'Chose an amount'],
    ['confirmed', 'Confirmed'],
    ['cancelled', 'Closed without confirming'],
  ]
  return (
    <Panel title="Membership interest" testId="membership-interest-panel">
      <p className="text-meta text-ink-600" data-testid="membership-interest-label">
        {r.label} Switch {r.switchOn ? 'on' : 'off'}.
      </p>
      <dl className="grid grid-cols-2 gap-2 text-body sm:grid-cols-4">
        {(
          [
            ['Confirmed interest', r.confirmedInterest, 'membership-interest-confirmed'],
            ['Members', r.uniqueMembers, 'membership-interest-members'],
            ['Creators', r.uniqueCreators, 'membership-interest-creators'],
            ['Not sure yet', r.notSure, 'membership-interest-not-sure'],
          ] as Array<[string, number, string]>
        ).map(([label, value, id]) => (
          <div key={id} className="rounded-xl bg-paper px-3 py-2">
            <dt className="text-meta text-ink-600">{label}</dt>
            <dd className="font-semibold tabular-nums text-ink-900" data-testid={id}>
              {value.toLocaleString('en-CA')}
            </dd>
          </div>
        ))}
      </dl>
      <p className="text-body text-ink-800" data-testid="membership-interest-hypothetical">
        Hypothetical monthly total if every confirmed interest became a membership: <b>${r.hypotheticalMonthlyDollars.toLocaleString('en-CA')}</b>{' '}
        <span className="text-meta text-ink-600">(interest, not revenue)</span>
      </p>
      {r.byAmount.length > 0 && (
        <ul className="grid gap-1 text-meta text-ink-700" data-testid="membership-interest-by-amount">
          {r.byAmount.map((a) => (
            <li key={a.amount} className="flex justify-between gap-2">
              <span>${a.amount} a month</span>
              <span className="tabular-nums">{a.count.toLocaleString('en-CA')}</span>
            </li>
          ))}
        </ul>
      )}
      <details>
        <summary className="cursor-pointer text-sm font-semibold text-brand-700">Dialog funnel, last 28 days</summary>
        <ul className="mt-2 grid gap-1 text-meta text-ink-700" data-testid="membership-interest-funnel">
          {steps.map(([k, label]) => (
            <li key={k} className="flex justify-between gap-2">
              <span>{label}</span>
              <span className="tabular-nums">
                {(r.funnel28d[k]?.events ?? 0).toLocaleString('en-CA')} ({(r.funnel28d[k]?.members ?? 0).toLocaleString('en-CA')} members)
              </span>
            </li>
          ))}
        </ul>
      </details>
    </Panel>
  )
}

const cad = (cents: number) => (cents / 100).toLocaleString('en-CA', { style: 'currency', currency: 'CAD' })
const pts = (n: number) => n.toLocaleString('en-CA', { maximumFractionDigits: 1 })
const RECONCILE_TEXT: Record<string, string> = {
  untraceable_views: 'entries not traceable to a valid live award',
  mispriced_views: 'entries priced differently from their configuration',
  overpaid_creators: 'creator entries above their viewer entry',
  negative_balances: 'negative balances',
  referrals_over_cap: 'referrals above the cap',
}

/**
 * SP-PRODUCT-003 v3.1 Package B (20270127000000): the shadow economy, founder only. What the proposed v3.1 economy
 * would have issued for the same validated activity, beside the live figures. Simulation only: never a member balance,
 * never paid; money values are research figures at the configured valuation. Renders nothing where the function is
 * missing.
 */
export function ShadowEconomyPanel() {
  const api = useAppApi()
  const [r, setR] = useState<ShadowReport | null | undefined>(undefined)
  const [error, setError] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  const load = () => {
    if (!api.founderShadowReport) return setR(null)
    api.founderShadowReport().then(
      (x) => (setError(null), setR(x)),
      (e) => (setError(e), setR(null)),
    )
  }
  useEffect(load, [api])
  if (r === undefined) return <Spinner label="Loading the pilot economy simulation…" />
  if (!r) return error ? <Message tone="error">{messageFor(error)}</Message> : null
  const run = async () => {
    if (!api.founderShadowRun) return
    setBusy(true)
    setNote(null)
    try {
      const x = await api.founderShadowRun()
      setNote(`Added ${x.views.toLocaleString('en-CA')} interactions, ${x.referralMilestones.toLocaleString('en-CA')} referral milestones and ${x.qualified.toLocaleString('en-CA')} qualifications.${x.more ? ' More remain: run again.' : ''}`)
      load()
    } catch (e) {
      setNote(messageFor(e))
    } finally {
      setBusy(false)
    }
  }
  const tiles: Array<[string, string, string]> = [
    ['Shadow points issued', pts(r.issued.total), 'shadow-issued'],
    [`In the last 28 days`, pts(r.issued.period), 'shadow-period'],
    ['Members earning', r.issued.members.toLocaleString('en-CA'), 'shadow-members'],
    ['Creators earning', r.issued.creators.toLocaleString('en-CA'), 'shadow-creators'],
    ['Per member', pts(r.issued.perMember), 'shadow-per-member'],
    ['Per creator', pts(r.issued.perCreator), 'shadow-per-creator'],
    ['Per interaction', pts(r.issued.perInteraction), 'shadow-per-interaction'],
    ['Live loyalty points', pts(r.live.loyaltyPoints), 'shadow-live'],
  ]
  return (
    <Panel title="Pilot economy simulation" testId="shadow-economy-panel">
      <p className="text-meta text-ink-600" data-testid="shadow-label">
        {r.label} Switch {r.switchOn ? 'on' : 'off'}. Configuration {r.config.version}.
      </p>
      <dl className="grid grid-cols-2 gap-2 text-body sm:grid-cols-4">
        {tiles.map(([label, value, id]) => (
          <div key={id} className="rounded-xl bg-paper px-3 py-2">
            <dt className="text-meta text-ink-600">{label}</dt>
            <dd className="font-semibold tabular-nums text-ink-900" data-testid={id}>
              {value}
            </dd>
          </div>
        ))}
      </dl>
      <p className="text-body text-ink-800" data-testid="shadow-reconciliation">
        {r.reconciliation.ok ? 'Reconciled: every entry traces to a valid live award or milestone and is priced by its configuration.' : `Reconciliation needs attention: ${r.reconciliation.problems.map(([k, n]) => `${n.toLocaleString('en-CA')} ${RECONCILE_TEXT[k] ?? k}`).join('; ') || 'see the report'}.`}
        {r.reconciliation.backlog > 0 && ` ${r.reconciliation.backlog.toLocaleString('en-CA')} valid live awards are not yet included: run the engine.`}
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className={buttonClass('secondary', 'sm')} onClick={run} disabled={busy || !r.switchOn || !api.founderShadowRun} data-testid="shadow-run">
          {busy ? 'Running…' : 'Run the simulation'}
        </button>
        {!r.switchOn && <span className="text-meta text-ink-600">Turn on the pilot economy simulation switch to run it.</span>}
        {r.lastRun && (
          <span className="text-meta text-ink-600" data-testid="shadow-last-run">
            Last run {new Date(r.lastRun.at).toLocaleString('en-CA')}
          </span>
        )}
      </div>
      {note && (
        <p className="text-meta text-ink-700" role="status" data-testid="shadow-run-note">
          {note}
        </p>
      )}
      <details>
        <summary className="cursor-pointer text-sm font-semibold text-brand-700">Relationship levels</summary>
        <ul className="mt-2 grid gap-1 text-meta text-ink-700" data-testid="shadow-levels">
          {r.levels.map((l) => (
            <li key={l.level} className="flex justify-between gap-2">
              <span>
                {l.name}: {pts(l.points)} CP a view
              </span>
              <span className="tabular-nums">{l.pairs.toLocaleString('en-CA')} pairs</span>
            </li>
          ))}
        </ul>
      </details>
      <details>
        <summary className="cursor-pointer text-sm font-semibold text-brand-700">Qualification and simulated redemption</summary>
        <ul className="mt-2 grid gap-1 text-meta text-ink-700" data-testid="shadow-qualification">
          <li>
            {r.qualification.qualified.toLocaleString('en-CA')} of {r.qualification.membersWithPoints.toLocaleString('en-CA')} members with points qualified (minimum {r.config.minRedemption.toLocaleString('en-CA')} CP)
          </li>
          <li>Median days to the threshold: {r.qualification.medianDaysToThreshold === null ? 'not yet reached' : pts(r.qualification.medianDaysToThreshold)}</li>
          <li>
            Simulated redemptions: {r.redemption.count.toLocaleString('en-CA')} ({pts(r.redemption.points)} CP, {r.redemption.members.toLocaleString('en-CA')} members)
          </li>
        </ul>
      </details>
      <details>
        <summary className="cursor-pointer text-sm font-semibold text-brand-700">Research money figures (founder only)</summary>
        <ul className="mt-2 grid gap-1 text-meta text-ink-700" data-testid="shadow-money">
          <li>Valuation assumption: {cad(r.config.centsPer1000)} per 1,000 CP</li>
          <li>Issued: {cad(r.money.issuedCents)}</li>
          <li>Outstanding: {cad(r.money.outstandingCents)}</li>
          <li>Outstanding and redeemable: {cad(r.money.redeemableOutstandingCents)}</li>
          <li>Advertising revenue needed at a 50/50 share: {cad(r.money.revenueRequiredCents)}</li>
          <li>Advertising revenue recorded: {cad(r.money.revenueRecordedCents)}</li>
        </ul>
      </details>
      <details>
        <summary className="cursor-pointer text-sm font-semibold text-brand-700">Integrity, last {r.integrity.days} days</summary>
        <ul className="mt-2 grid gap-1 text-meta text-ink-700" data-testid="shadow-integrity">
          <li>Reciprocal pairs: {r.integrity.reciprocalPairs.toLocaleString('en-CA')}</li>
          <li>Coordinated activity signals: {r.integrity.coordinatedSignals.toLocaleString('en-CA')}</li>
          <li>Referrals that earned nothing: {r.integrity.invalidReferrals.toLocaleString('en-CA')}</li>
          <li>Top 5 members' share: {Math.round(r.integrity.top5Share * 100)}%</li>
          <li>Points involving sample or synthetic accounts: {pts(r.integrity.sampleAssistedPoints)}</li>
        </ul>
      </details>
    </Panel>
  )
}

/**
 * SP-UX-002 v1.3 S5 (20270126600000): Home recommendations. Suggestions switch themselves off when a page would have
 * displaced a followed post, when Home measurement is unhealthy (daily fail-safe) or when lower reach is confirmed;
 * this says so and why. Turning them back on stays the founder's own switch (ux13_home_suggestions, Operational
 * switches). Renders nothing where the function is missing.
 */
export function HomeRecommendationsPanel() {
  const api = useAppApi()
  const [s, setS] = useState<HomeRecommendationsStatus | null | undefined>(undefined)
  const [error, setError] = useState<unknown>(null)
  // Coverage (app_founder_home_measurement); null where it is missing or could not be read.
  const [coverage, setCoverage] = useState<HomeMeasurementRow[] | null>(null)
  useEffect(() => {
    if (!api.founderHomeRecommendations) return setS(null)
    api.founderHomeRecommendations().then(
      (x) => setS(x),
      (e) => (setError(e), setS(null)),
    )
    api.founderHomeMeasurement?.(28).then(
      (x) => setCoverage(x),
      () => setCoverage(null),
    )
  }, [api])
  if (s === undefined) return <Spinner label="Loading Home recommendations…" />
  if (!s) return error ? <Message tone="error">{messageFor(error)}</Message> : null
  const reach = s.reach[0] ?? null
  return (
    <Panel title="Home recommendations" testId="home-recommendations-panel">
      {s.suspended && (
        <Message tone="error">
          <span className="block font-semibold" data-testid="home-recommendations-suspended">
            Suggestions were switched off automatically{s.suspension ? ` on ${when(s.suspension.at)}` : ''}.
          </span>
          {s.suspension?.reason && <span className="block">{s.suspension.reason}</span>}
          <span className="block">Turn ux13_home_suggestions back on in Operational switches once you are satisfied.</span>
        </Message>
      )}
      <dl className="grid grid-cols-1 gap-2 text-body sm:grid-cols-2">
        <div className="rounded-xl bg-paper px-3 py-2">
          <dt className="text-meta text-ink-600">Suggestions</dt>
          <dd className="font-semibold text-ink-900" data-testid="home-recommendations-switch">
            {s.switchOn ? 'On' : s.suspended ? 'Off (suspended)' : 'Off'}
          </dd>
        </div>
        <div className="rounded-xl bg-paper px-3 py-2">
          <dt className="text-meta text-ink-600">Last fail-safe check</dt>
          <dd className="font-semibold text-ink-900" data-testid="home-recommendations-check">
            {s.lastCheck
              ? `${when(s.lastCheck.at)}: measurement ${s.lastCheck.measureHealthy ? 'healthy' : 'unhealthy'}${s.lastCheck.failsafeActed ? ', suggestions switched off' : ''}`
              : 'Not run yet'}
          </dd>
        </div>
      </dl>
      <div className="rounded-xl bg-paper px-3 py-2 text-body" data-testid="home-recommendations-reach">
        <p className="text-meta text-ink-600">Reach{reach ? ` (${reach.day})` : ''}</p>
        <p className="font-semibold text-ink-900">{reach ? REACH_STATE[reach.state] : 'Not evaluated yet'}</p>
        {reach && reach.short.length > 0 && (
          <ul className="mt-1 space-y-0.5 text-meta text-ink-700">
            {reach.short.map((m) => (
              <li key={m.name}>
                {minimumName(m.name)}: {m.have ?? '–'} of {m.need ?? '–'} needed
              </li>
            ))}
          </ul>
        )}
      </div>
      {s.alerts.length > 0 && (
        <div>
          <h3 className="text-sm font-semibold text-ink-800">Alerts, newest first</h3>
          <ul className="mt-1 space-y-1 text-meta text-ink-700" data-testid="home-recommendations-alerts">
            {s.alerts.map((a, i) => (
              <li key={i}>
                {when(a.at)}: {ALERT_KIND[a.kind] ?? a.kind}
                {a.suspended ? ' (switched off)' : ''}. {a.reason}
              </li>
            ))}
          </ul>
        </div>
      )}
      <HomeMeasuresView measures={s.measures ?? null} coverage={coverage} />
    </Panel>
  )
}

const pct = (n: number, d: number) => (d > 0 ? `${Math.round((n / d) * 1000) / 10}%` : '–')
const FOLLOW_SOURCE: Record<string, string> = {
  suggestion: 'Home suggestions',
  discover: 'Discover',
  search: 'Search',
  post: 'A post',
  profile: 'Profile',
  comment: 'A comment',
  catch_up: 'Catch up',
  other: 'Other',
  unknown: 'Not recorded',
}

/**
 * SP-UX-002 v1.3 measures (AC-10-2), founder only, counts only, sample, synthetic, test and official activity left out
 * (AC-10-3): coverage by creator cohort (delivery and reach, reported separately), suggestion share, topic and tag taps,
 * follows by source and topics per post.
 */
function HomeMeasuresView({ measures, coverage }: { measures: HomeMeasures | null; coverage: HomeMeasurementRow[] | null }) {
  if (!measures && !coverage) return null
  const cohorts = (['established', 'new'] as const).map((c) => {
    const rows = (coverage ?? []).filter((r) => r.cohort === c)
    const sum = (k: 'posts' | 'eligible' | 'served' | 'viewed') => rows.reduce((t, r) => t + r[k], 0)
    return { cohort: c, posts: sum('posts'), eligible: sum('eligible'), served: sum('served'), viewed: sum('viewed') }
  })
  const share = measures?.suggestionShare
  const rows = share ? share.relationship + share.interest + share.popular : 0
  const sources = Object.entries(measures?.followsBySource ?? {}).sort((x, y) => y[1] - x[1])
  return (
    <div className="space-y-2" data-testid="home-measures">
      <h3 className="text-sm font-semibold text-ink-800">Measures, last {measures?.days ?? 28} days</h3>
      {coverage && (
        <div className="rounded-xl bg-paper px-3 py-2 text-body" data-testid="home-measures-coverage">
          <p className="text-meta text-ink-600">Coverage of followed posts (7-day windows closed)</p>
          <ul className="mt-1 space-y-0.5 text-meta text-ink-700">
            {cohorts.map((c) => (
              <li key={c.cohort}>
                {c.cohort === 'new' ? 'New creators' : 'Established creators'}: {c.posts} posts, delivery {pct(c.served, c.eligible)}, reach {pct(c.viewed, c.eligible)} of{' '}
                {c.eligible} eligible
              </li>
            ))}
          </ul>
        </div>
      )}
      {measures && share && (
        <dl className="grid grid-cols-1 gap-2 text-body sm:grid-cols-2">
          <div className="rounded-xl bg-paper px-3 py-2" data-testid="home-measures-share">
            <dt className="text-meta text-ink-600">Suggestion share</dt>
            <dd className="font-semibold text-ink-900">{pct(share.interest + share.popular, rows)}</dd>
            <dd className="text-meta text-ink-700">
              {share.interest} from interests, {share.popular} popular, {share.relationship} followed rows
            </dd>
          </div>
          <div className="rounded-xl bg-paper px-3 py-2" data-testid="home-measures-taps">
            <dt className="text-meta text-ink-600">Topic pages opened</dt>
            <dd className="text-ink-900">
              {measures.topicTaps.topic} from topics, {measures.topicTaps.tag} from post tags
            </dd>
          </div>
          <div className="rounded-xl bg-paper px-3 py-2" data-testid="home-measures-follows">
            <dt className="text-meta text-ink-600">Follows by source</dt>
            <dd className="text-meta text-ink-700">
              {sources.length > 0 ? sources.map(([k, n]) => `${FOLLOW_SOURCE[k] ?? k}: ${n}`).join(', ') : 'None yet'}
            </dd>
          </div>
          <div className="rounded-xl bg-paper px-3 py-2" data-testid="home-measures-topics">
            <dt className="text-meta text-ink-600">Topics per post</dt>
            <dd className="text-meta text-ink-700">
              {['0', '1', '2', '3'].map((k) => `${k === '0' ? 'none' : k}: ${measures.topicsPerPost[k] ?? 0}`).join(', ')}
            </dd>
          </div>
        </dl>
      )}
    </div>
  )
}

const SWITCH_TEXT: Record<SwitchFeature, { title: string; body: string }> = {
  ads: { title: 'Advertising', body: 'Sponsored posts in Home and under posts.' },
  sharing: { title: 'Sharing', body: 'Copy link and the share sheet on posts.' },
  video_posts: { title: 'New video uploads', body: 'New video posts. Turns on only once the video storage cap is set (see Video posts below).' },
  video_playback: { title: 'Video playback', body: 'Playing videos already published. Separate from uploads, so pausing uploads never hides existing videos.' },
  progression: { title: 'Progression', body: 'Goals and simulated locked earnings in My Split. Nobody qualifies while it is off or until you set every goal value.' },
  profile_covers: {
    title: 'Profile covers',
    body: 'Members add, reposition, replace and remove their own cover image. Keep it off until Member Privacy Notice 1.1 (cover images) is published and required. Removing a cover always stays possible.',
  },
  profile_reposts: {
    title: 'Reposts on profiles',
    body: "Visitors see a member's Reposts tab, each post credited to its creator. Disclosed in Member Privacy Notice 1.1 (section 5).",
  },
  post_viewer_counts: {
    title: 'Post view counts',
    body: 'Members see how many different people viewed a post, once at least 5 have; never who. Disclosed in Member Privacy Notice 1.1 (section 5).',
  },
  follow_lists_public: {
    title: "Others' follower lists",
    body: "Members see who another member follows and who follows them. Keep it off until a Member Privacy Notice that discloses it is published and required.",
  },
  registration_funnel: {
    title: 'Registration funnel',
    body: 'Keeps the registration steps people reach (link opened, sign-up sent, confirmed, setup finished, refused and why) with a random id per browser tab, never an email, address or account; kept 90 days, then daily counts only. Keep it off until a Member Privacy Notice that discloses it is published and required.',
  },
  my_split_tabs: {
    title: 'My Split tabs',
    body: 'My Split as Overview, How to Earn and History. How to Earn explains the rules in force, with every number read from the rewards engine. No earning rule, balance or reward changes.',
  },
  membership_interest: {
    title: 'Membership interest',
    body: 'No effect on members any more: the paid Support dialog was removed from the member app (SP-PRODUCT-007, Dec 23), so this switch changes nothing they see. Interest recorded earlier stays under Membership interest. Nothing is charged and no payment is taken.',
  },
  shadow_engine: {
    title: 'Pilot economy simulation',
    body: 'Lets you run the shadow engine: it records, in a separate founder-only ledger, what the proposed v3.1 economy would have issued for the same validated activity. Members never see it, no live rule, balance or ledger changes, and nothing is paid. Its money figures are research assumptions.',
  },
  reactions: {
    title: 'Reactions (React to this)',
    body: "Members can share another member's post with their own video reaction added (recorded or uploaded; since Dec 27 new reactions are videos only, and earlier written and photo reactions still show), with the original embedded and its creator credited. Creators choose who may do this. Reactions earn nothing in the live economy; the 50/50 split is recorded for the pilot simulation only.",
  },
  activity_centre: {
    title: 'Activity Centre',
    body: "A bell in the header opens the Activity Centre: Notifications (likes, comments, replies, reactions, follows, reposts and mentions, with today's points), Conversations (the discussions you follow, unread replies first) and My Activity (your own comments, reactions, reposts, likes and saves). It reads what is already recorded, every 60 seconds at most; nothing is sent by email or push, and nothing is earned or paid.",
  },
  pilot_split: {
    title: 'My Split pilot view',
    body: "A Pilot page in My Split shows each member what the proposed pilot economy (the shadow engine) holds for them, in points only: lifetime, available, pending and simulated redeemed points, progress to 2,500, the qualification checklist, their level with each creator, points per post and recognition milestones. No money value is shown, nothing can be redeemed, and nothing is earned or paid. It reads what the shadow engine has recorded, so it is empty until the founder runs it.",
  },
  home_own_posts: {
    title: 'Your posts on Home',
    body: "Each member's own posts and reactions appear in their Home feed among the posts they follow, by publishing time, on every device and whatever their age. Never their reposts, and not in Following or My Clique. Viewing your own posts earns nothing, and Home's measurement leaves them out. Off: Home never shows the member's own posts.",
  },
  profile_grid: {
    title: 'Profile grid',
    body: "A profile's Posts and Reposts tabs show posts as a grid of tiles: a photo, a video's poster with its length, or the start of a text post, with reactions and reposts marked. Tapping a tile opens the post, and Back returns to the same place in the grid. The same posts, order and privacy as the list; Saved stays private. Off: full post cards, as before.",
  },
  composer_v2: {
    title: 'Simplified composer',
    body: "Create opens on \"What's on your mind?\" with your name and picture, Camera, Library, @ and Publish kept above the keyboard, and a compact topic chip that opens only when a topic is needed. Publishing, media limits and checks, and reaction attribution are unchanged. Off: the current composer.",
  },
  mentions: {
    title: 'Recorded mentions',
    body: "Notifications shows @mentions recorded when a post, reaction or comment was written, tied to the member rather than their handle, so a renamed member keeps theirs and nobody inherits an old handle's mentions. Typing @ in the simplified composer offers people you're connected to first. At most 10 people alerted per item; mentions earn nothing. Off: Notifications finds mentions in the text, as before.",
  },
  design_v2: {
    title: 'New visual system',
    body: "Members see the SP-PRODUCT-004 look: cobalt for identity, seafoam for relationships and a cool white reading surface, with Inter headings, softer cards and the new spacing. Screens change one milestone at a time behind this switch. Nothing a member does, earns or sees changes, only how it looks. Off: the current look.",
  },
  take_v2: {
    title: 'Stronger reaction screen',
    body: "React to this shows the original at the top, playable and credited to its creator, with the member's reaction in its own section and a distinct Share reaction button. SP-PRODUCT-004B: React to this then opens the video choices, Record or Upload a video (Record needs the camera switches; joining paused recordings and playing them in sync with the original need sequenced reactions). A reaction is published exactly as before, with the same attribution, limits and checks, and earns nothing. Off: the current reaction screen.",
  },
  take_capture: {
    title: 'Record a reaction with the camera',
    body: "On the reaction screen members can record a video with their camera and microphone, with the original playing in a small window while they record. The recording goes through the usual upload checks and limits; the original is never copied into it. Members who refuse camera access can still pick a video file. Off: files only, as before.",
  },
  creator_styling: {
    title: 'Creator styling for text posts',
    body: "An Aa button in the composer lets creators style a text post: bold, cobalt or seafoam-underlined words they choose, one of four backgrounds (white, soft seafoam, pale cobalt, midnight blue) and left or centred text, with a live preview. Nothing is emphasised automatically. Styling is stored as a small checked description, never markup. Publishing is unchanged and nothing earns. Off: every post shows as plain text.",
  },
  take_sequencing: {
    title: 'Sequenced reactions',
    body: "On the reaction screen members arrange up to ten pieces around the original: their own recorded clips or short lines of text, before it, after it, alongside it in a small window, or at moments where the original pauses for their comment and then carries on. Viewers see it play as one video. Every clip goes through the usual video checks and limits, the original is never copied, the creator's reaction setting applies, and nothing earns. Off: reactions show as ordinary reactions.",
  },
  live_camera: {
    title: 'Live camera',
    body: "Camera on Create Post, and recording on the reaction screen (including sequenced reaction clips), open the live viewfinder in the app. Recordings go through the usual upload checks and limits, and nothing earns. Off: there is no Camera button and no recording; Library always stays, so members still add photos and videos from their files. This is the quick way back if the camera misbehaves on a device.",
  },
  video_autoplay: {
    title: 'Video autoplay (muted)',
    body: "Videos start playing, muted, once most of the video is on screen, and pause when scrolled away; one plays at a time. Autoplay never counts towards Connection Points: nothing is recorded until the member taps the video, turns the sound on or presses play, and then every existing rule applies unchanged. No autoplay for members who ask for reduced motion or to save data. Members can choose in Settings to start videos with sound. It raises video delivery (links and bytes), which the video delivery estimate shows. Off: videos wait for the member to press play, as before.",
  },
  conversations: {
    title: 'Conversations (threaded comments)',
    body: "Comments on a post become threads: direct replies, follow or mute a conversation, unread replies, a pinned comment and hiding comments on your own posts. Comments are no longer shared as reactions (reactions are videos); comments shared earlier still show on their reactions. Comments are written exactly as before; nothing is earned or paid.",
  },
  repost_mutes: {
    title: 'Mute reposts',
    body: "Members can mute another member's reposts on Home from that member's profile menu. Their own posts, follows and Cliques are unaffected. Unmuting always stays possible.",
  },
  referral_auto_confirm: {
    title: 'Automatic referral confirmation',
    body: 'Qualified referrals that pass every eligibility and integrity check are confirmed at once (10 points), through the same decision as your approval. A referral with a concern still waits for you in Referrals and rewards, with the reason. Keep it off until the Rewards Rules that describe it are published and required.',
  },
  reaction_identity: {
    title: 'Reaction identity',
    body: 'The Splitpost reaction icon in every post action row (Home, Discover, Profile and the post), with a first-use explanation, and reaction posts headed "X reacted to Y" with the original and the reaction creator told apart. One-tap Repost is unchanged. Nothing is earned or paid. Off: the current React pill and reaction card.',
  },
  profile_reactions: {
    title: 'Profile Reactions tab',
    body: "A profile shows Posts, Reactions, Reposts and Saved (Saved to its owner only), with originals and reactions counted and listed separately and the counts aligned. Saved content is kept whatever the setting. Off: Posts, Reposts and Saved as before.",
  },
  activity_feed: {
    title: 'Unified Activity feed',
    body: 'Activity becomes one chronological feed (Today, Yesterday, Earlier) with unread markers, each item read when opened, and Mark all as read. Two views, All and Conversations (SP-PRODUCT-007H); with design_v2 the bell also counts unread conversations, each once. Opening Activity never marks everything read. Off: the current Activity Centre.',
  },
  founder_intelligence: {
    title: 'Founder intelligence',
    body: "A founder-only dashboard in Control Center: points issued and their cumulative total, audience and creator allocations, reaction attribution with withheld shares, qualification against 2,500 CP, weekly connections, retention and levels, concentration, holds, referrals and a simulated money exposure, for 7, 28, 90 days or 12 months. Aggregates only, never a member's name; genuine pilot activity apart from founder, tester and sample accounts; live and simulated figures labelled. Reading it changes nothing and members never see it. Off: no dashboard.",
  },
  sequenced_mentions: {
    title: 'Mentions in sequenced reactions',
    body: "Members can @mention people in the lines of text of a sequenced reaction, with the same suggestions as everywhere else, and the names show as links when it plays. A member named in the caption and the lines is alerted once per reaction, with every mention rule: only people the author can see, never across a block, only members who accepted the privacy notice that covers mentions, at most 10 per reaction. Needs Mentions and Sequenced reactions on. Nothing is earned or paid. Off: the lines of text are plain text and nobody named there is alerted.",
  },
  visual_first: {
    title: 'Visual first',
    body: "A new post needs a photo or video; the caption stays optional. Comments and Official posts are unchanged (reactions are videos since Dec 27; earlier written reactions still show). Posts with only text, and reactions to them, leave Home, the Clique strip, Discover, search, reposts, recommendations and other members' profiles; each member still sees all of their own on their profile, and a post's own link still opens. Nothing is deleted: every post, comment, like, repost, report and point is kept. Off: text posts publish and appear everywhere, as before.",
  },
  design_v3: {
    title: 'v8 redesign (the whole app)',
    body: "Turns on the full v8 redesign from the founder-approved prototype: every member screen in the new look (Home, Discover and interest pages, posts and reactions, Create, profiles, My Split and Community Champions, Activity, Insights, Settings and the sheets), in both the Light and Dark skins. It turns on the design_v2 visual system too. Only the look changes: no post, point, reward or analytics changes. Off: the app is exactly today's app.",
  },
  comment_photos: {
    title: 'Photos in comments',
    body: "Members can add one photo to a comment or a reply, with or without words, up to 20 a day; each also counts toward the shared 30 photo uploads a day (and none after 10 photo posts in a day). Photos are re-encoded with no location or camera details kept, follow the photo switch and audience, show only to people who can see the comment, and can be reported; a photo never earns points. Needs Conversations and Photos on. Keep this off until Production requires privacy notice 1.6 (the founder's policy requirement run is confirmed). Off: nobody can add a photo to a comment; photos already in comments still show.",
  },
  push_notifications: {
    title: 'Phone notifications',
    body: "Members who turn it on get notifications on their phone or computer: reactions, comments and mentions right away; likes and new followers in one summary a day; quiet from 10 pm to 8 am. Each member chooses which, and whether names and words show on the lock screen. They are offered once, after a post goes up, and always in Settings. Only members who accepted the privacy notice that covers them (1.7) are offered or sent anything, nobody's Clique is ever mentioned, and they never carry points. Needs the notifications worker deployed and scheduled (docs/PUSH-NOTIFICATIONS.md). Off: nothing is offered or sent; every choice is kept.",
  },
  ad_test: {
    title: 'Test ads in the feed',
    body: "Shows made up ads between posts on Home, always labelled Test ad, and counts how often they are seen, tapped, scrolled past and hidden, and how long visits last. No real advertiser, no money and no points, and nothing about a member chooses which ad they see. The results, how often ads show and the optional ad free group are in Control Center, Ad test. Only members who accepted the privacy notice that covers them (1.8) are shown any. Real advertising stays apart, behind Ads. Off: no test ad is shown or counted; the results so far stay.",
  },
  video_measurement: {
    title: 'Video measurement',
    body: "Counts how long videos are watched and estimates how much data they use, by video length, for the Monetization Lab in Control Center. Totals only: nothing says who watched, which video it was or at what time. It shows no ads, costs nothing extra and changes no points, rewards or views. Off: nothing is counted; the totals so far stay.",
  },
  ad_test_video: {
    title: 'Test ads in videos',
    body: "Shows test ads before and during videos of 3 minutes or more that a member chose to play: one before the video, one more from 8 minutes, two more from 15. Each can be skipped after 5 seconds, and the video carries on from where it was. Never in reactions, videos that play by themselves or a member's own. The ads are the campaigns in Ad campaigns that are on and have a video; how often, and the results, are in the Monetization Lab. Only members who accepted Privacy Notice 1.9 are shown any. No advertiser pays, and no points or rewards change. Apart from Test ads in the feed. Off: none is shown or counted; the results so far stay.",
  },
  creator_path: {
    title: 'Creator path',
    body: "Adds Your path as the first tab in My Split: five steps from showing up to creating full time, a goal and a posting rhythm kept on the member's own device, this week's plan and their community in totals. Nobody is named, small numbers show as fewer than 5, and only the member sees their own. Monthly supporters and income show as planned, with no amounts. You see it while this is off. Off: nobody else does, and nothing is lost.",
  },
  active_points: {
    title: 'Active points',
    body: "Creators earn 1 point for each person who sees a post of theirs for the first time. Members earn 10 for adding a creator to their Clique, 2 for a real comment on a Clique creator's post, and 2 for coming back on another day to something new from them, each with a daily limit. Points update while the app is open. They are simulated, have no cash value and count toward no settlement, qualification or Champions place. Nothing counts until this is on and members must accept Rewards Rules 1.6 and Privacy Notice 1.11. If the live points engine is ever installed here, creators would be counted twice while both run (docs/CREATOR-PATH.md). Off: nothing new counts; points already earned stay.",
  },
  long_videos: {
    title: 'Longer videos',
    body: "Lets you and the members listed under Longer videos pilot post videos of up to 20 minutes, with 3 GB of space for their videos. Everyone else stays at 5 minutes and 1 GB, and reactions stay at 5 minutes for all. Everyone can watch the longer videos. No ads, points or rewards change. Off: new uploads are back to 5 minutes; longer videos already posted keep playing.",
  },
}

export function SwitchesPanel() {
  const api = useAppApi()
  const [s, setS] = useState<FounderSwitches | null | undefined>(undefined)
  const [reason, setReason] = useState('')
  const [error, setError] = useState<unknown>(null)
  // Video posts: offered once the storage cap is set (20261220000000, the founder's release decision; the server checks again).
  const [videoReady, setVideoReady] = useState(false)
  const load = () => {
    api.founderVideoStatus().then(
      (v) => setVideoReady(v?.ready === true),
      () => setVideoReady(false),
    )
    return api.founderSwitches().then(
      (x) => setS(x),
      (e) => (setError(e), setS(null)),
    )
  }
  useEffect(() => {
    void load()
    // The video readiness panel records device tests and the cap: look again when it does.
    const again = () => void load()
    window.addEventListener(VIDEO_READINESS_EVENT, again)
    return () => window.removeEventListener(VIDEO_READINESS_EVENT, again)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api])
  if (s === undefined) return <Spinner label="Loading switches…" />
  if (!s) return error ? <Message tone="error">{messageFor(error)}</Message> : null
  async function flip(feature: SwitchFeature, enabled: boolean) {
    setError(null)
    try {
      await api.founderSetSwitch(feature, enabled, reason)
      setReason('')
      await load()
    } catch (err) {
      setError(err)
    }
  }
  return (
    <Panel title="Operational switches" testId="switches-panel">
      <p className="text-body text-ink-700">Takes effect at once for everyone. Each change needs a reason and is recorded.</p>
      <label className="block text-sm font-semibold text-ink-800">
        Reason
        <input
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          maxLength={300}
          placeholder="For example: pausing ads to review a complaint"
          className={input}
        />
      </label>
      <ul className="space-y-2">
        {s.switches.map((x) => (
          <li key={x.feature} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-paper px-4 py-3">
            <span className="min-w-0 wrap-anywhere">
              <span className="block font-semibold text-ink-900">
                {SWITCH_TEXT[x.feature]?.title ?? x.feature}: {x.enabled ? 'On' : 'Off'}
              </span>
              <span className="block text-meta text-ink-600">{SWITCH_TEXT[x.feature]?.body}</span>
            </span>
            <button
              type="button"
              onClick={() => void flip(x.feature, !x.enabled)}
              disabled={x.feature === 'video_posts' && !x.enabled && !videoReady}
              className={`${buttonClass(x.enabled ? 'secondary' : 'primary', 'sm')} h-auto! min-h-8 max-w-full whitespace-normal! py-1.5 text-center wrap-anywhere`}
            >
              {x.enabled
                ? `Turn ${SWITCH_TEXT[x.feature]?.title.toLowerCase() ?? x.feature} off`
                : `Turn ${SWITCH_TEXT[x.feature]?.title.toLowerCase() ?? x.feature} on`}
            </button>
          </li>
        ))}
      </ul>
      <p className="text-meta text-ink-600">
        Also: registration {s.registrationPaused ? 'paused' : 'open'}, rewards {s.rewardsPaused ? 'paused' : 'on'}, photo posts {s.photosEnabled ? 'on' : 'off'}
        , external access {s.externalAccessApproved ? 'open' : 'closed'}.
      </p>
      {error !== null && <Message tone="error">{messageFor(error)}</Message>}
      {s.recent.length > 0 && (
        <details>
          <summary className="cursor-pointer text-sm font-semibold text-brand-700">Recent changes</summary>
          <ul className="mt-2 space-y-1 text-meta text-ink-700">
            {s.recent.map((r, i) => (
              <li key={i}>
                {new Date(r.changedAt).toLocaleString()}: {r.feature} {r.enabled ? 'on' : 'off'}. {r.reason}
              </li>
            ))}
          </ul>
        </details>
      )}
    </Panel>
  )
}

const REQUEST_KIND: Record<string, string> = { access: 'Copy of data', correction: 'Correction', deletion: 'Delete account' }

function RequestItem({ r, onChanged }: { r: FounderMemberRequest; onChanged: () => void }) {
  const api = useAppApi()
  const [note, setNote] = useState('')
  const [confirm, setConfirm] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const [result, setResult] = useState<string | null>(null)
  async function run(f: () => Promise<unknown>, done: string) {
    setBusy(true)
    setError(null)
    try {
      await f()
      if (done) setResult(done)
      onChanged()
    } catch (err) {
      setError(err)
    } finally {
      setBusy(false)
    }
  }
  return (
    <li className="rounded-2xl bg-paper px-4 py-3">
      <p className="font-semibold text-ink-900">
        {REQUEST_KIND[r.kind]} · {r.username ? `@${r.username}` : 'account deleted'}
      </p>
      <p className="text-meta text-ink-600">
        {r.status} · {new Date(r.createdAt).toLocaleDateString()}
      </p>
      {r.details && <p className="mt-1 whitespace-pre-wrap text-body text-ink-800">{r.details}</p>}
      {r.status === 'open' && (
        <div className="mt-2 space-y-2">
          {r.kind !== 'deletion' ? (
            <>
              <label className="block text-sm font-semibold text-ink-800">
                Note (recorded)
                <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} className={input} />
              </label>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void run(() => api.founderResolveMemberRequest(r.id, true, note), 'Marked done.')}
                  className={buttonClass('primary', 'sm')}
                >
                  Mark done
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void run(() => api.founderResolveMemberRequest(r.id, false, note), 'Declined.')}
                  className={buttonClass('secondary', 'sm')}
                >
                  Decline
                </button>
              </div>
            </>
          ) : (
            <>
              <p className="text-body text-ink-700">
                Deleting removes the account, profile, posts, comments and follows, queues their files for removal and forfeits unsettled simulated points. The
                ledger keeps anonymous rows so every month still reconciles. This cannot be undone.
              </p>
              <label className="block text-sm font-semibold text-ink-800">
                Type the username to confirm
                <input value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="off" className={input} />
              </label>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={busy || !confirm.trim()}
                  onClick={() =>
                    void run(async () => {
                      const x = await api.founderDeleteMember(r.id, confirm)
                      setResult(`Deleted. ${x.postsRemoved} posts removed, ${x.awardsForfeited} simulated awards forfeited.`)
                    }, '')
                  }
                  className={buttonClass('danger', 'sm')}
                >
                  Delete this account
                </button>
                <label className="sr-only" htmlFor={`decline-${r.id}`}>
                  Reason for declining
                </label>
                <input
                  id={`decline-${r.id}`}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Reason to decline"
                  className={`${input} sm:w-56`}
                />
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void run(() => api.founderResolveMemberRequest(r.id, false, note), 'Declined.')}
                  className={buttonClass('secondary', 'sm')}
                >
                  Decline
                </button>
              </div>
            </>
          )}
        </div>
      )}
      {result && (
        <p role="status" className="mt-2 text-sm font-semibold text-brand-800">
          {result}
        </p>
      )}
      {error !== null && (
        <div className="mt-2">
          <Message tone="error">{messageFor(error)}</Message>
        </div>
      )}
    </li>
  )
}

export function PrivacyRequestsPanel() {
  const api = useAppApi()
  const [rows, setRows] = useState<FounderMemberRequest[] | undefined>(undefined)
  const [error, setError] = useState<unknown>(null)
  const load = () =>
    api.founderMemberRequests().then(
      (r) => setRows(r),
      (e) => (setError(e), setRows([])),
    )
  useEffect(() => {
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api])
  const open = rows?.filter((r) => r.status === 'open').length ?? 0
  return (
    <Panel title={`Privacy requests${open ? ` (${open} open)` : ''}`} testId="privacy-requests-panel">
      {error !== null && <Message tone="error">{messageFor(error)}</Message>}
      {rows === undefined && <Spinner label="Loading requests…" />}
      {rows && rows.length === 0 && <p className="text-body text-ink-600">No requests.</p>}
      {rows && rows.length > 0 && (
        <ul className="space-y-2">
          {rows.map((r) => (
            <RequestItem key={r.id} r={r} onChanged={() => void load()} />
          ))}
        </ul>
      )}
    </Panel>
  )
}

const GROUP_LABEL: Record<string, string> = { active_creator: 'Creator', aspiring_creator: 'Aspiring creator', supporter: 'Supporter' }
const STATUS_LABEL: Record<string, string> = {
  sending: 'being sent', sent: 'accepted by the email provider (delivery not yet confirmed)', delayed: 'delivery delayed', delivered: 'delivery confirmed',
  failed: 'email failed', bounced: 'bounced', complained: 'delivered, marked as spam', accepted: 'invitation accepted', expired: 'expired', replaced: 'replaced',
}
const RESULT_LABEL: Record<string, string> = {
  imported: 'copied for review', skipped: 'already here or a member', withdrawn: 'withdrawals carried', invitations_removed: 'open invitations removed',
  deleted: 'deletion requests carried', declined: 'declines recorded', outcomes_recorded: 'invited outcomes carried to the waitlist',
  sent: 'invitations accepted by the email provider (delivery is confirmed separately)', failed: 'emails refused or not reached (retried next time)',
  retried: 'earlier failures resent', not_confirmed: 'no longer eligible (dropped)', already_invited: 'already invited',
  outcomes_pending: 'outcomes still to reach the waitlist (carried next time)',
  details_stored: 'application answers read', summary_stored: 'waitlist counts read',
}

/**
 * BL-009: the waitlist to member journey, all from Control Center. The
 * waitlist stays the authoritative record; Import copies only verified,
 * consenting applicants (the minimum for review) for 30 days at most. You
 * approve applicants into a cohort or decline them; Send rechecks each one
 * with the waitlist and emails a personal, single-use invitation. While
 * external access is closed, the database refuses to create any invitation.
 */
export function WaitlistPanel() {
  const api = useAppApi()
  const [o, setO] = useState<WaitlistOverview | null | undefined>(undefined)
  const [picked, setPicked] = useState<string[]>([])
  const [cohort, setCohort] = useState<'fan' | 'creator' | 'tester'>('fan')
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<unknown>(null)
  const [result, setResult] = useState<WaitlistBridgeResult | null>(null)
  const [confirmSend, setConfirmSend] = useState(false)
  const [forgetting, setForgetting] = useState<string | null>(null)
  const [forgetEmail, setForgetEmail] = useState('')
  const [filter, setFilter] = useState<ApplicantFilter>(NO_FILTER)
  // SP-PRODUCT-005A (20270129700000): the shortlist and invitation waves; null before it, and the panel keeps its single send.
  const [waves, setWaves] = useState<WaitlistWaves | null>(null)
  const [tab, setTab] = useState<'review' | 'shortlist' | 'waves'>('review')
  const load = () =>
    Promise.all([
      api.founderWaitlist().then(
        (x) => setO(x),
        (e) => (setError(e), setO(null)),
      ),
      api.founderWaitlistWaves().then(
        (x) => setWaves(x),
        () => setWaves(null),
      ),
    ])
  useEffect(() => {
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api])
  async function act(name: string, fn: () => Promise<unknown>) {
    setBusy(name)
    setError(null)
    try {
      const out = await fn()
      if (out && typeof out === 'object') setResult(out as WaitlistBridgeResult)
      setPicked([])
      await load()
    } catch (err) {
      setError(err)
    } finally {
      setBusy(null)
      setConfirmSend(false)
      setForgetting(null)
    }
  }
  if (o === undefined) return <Spinner label="Loading the waitlist…" />
  if (o === null) return error ? <Message tone="error">{messageFor(error)}</Message> : null
  const inv = o.invitations
  const pct = (a: number, b: number) => (b > 0 ? `${Math.round((a / b) * 100)}%` : 'none yet')
  const approved = o.applicants.filter((a) => a.decision === 'approved').length
  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]))
  // SP-PRODUCT-005A: the founder filters and picks by hand; nothing is selected for them.
  const shown = filterApplicants(o.applicants, filter)
  const countries = [...new Set(o.applicants.map((a) => a.country).filter((c): c is string => !!c))].sort()
  const shortlisted = o.applicants.filter((a) => a.decision === 'approved').length
  const tabs: Array<['review' | 'shortlist' | 'waves', string]> = [
    ['review', `Review (${o.applicants.length - shortlisted})`],
    ['shortlist', `Shortlist (${shortlisted})`],
    ['waves', `Waves (${waves?.waves.filter((w) => w.status !== 'cancelled').length ?? 0})`],
  ]
  return (
    <Panel title="Waitlist and invitations" testId="waitlist-panel">
      <p className="text-body text-ink-700">
        {waves
          ? 'The waitlist stays the record of who applied. Import copies verified applicants who agreed to be contacted, for up to 30 days. Shortlist them into a cohort, place them in a wave, then invite the wave: each one is checked with the waitlist again and gets a personal link that works once and lasts 14 days.'
          : 'The waitlist stays the record of who applied. Import copies verified applicants who agreed to be contacted, for up to 30 days. Approve them into a cohort, then send: each one is checked with the waitlist again and gets a personal link that works once and lasts 14 days.'}
      </p>
      <p className="text-body font-semibold" data-testid="waitlist-may-send">
        {o.maySend ? 'Invitations can be sent.' : 'Invitations are closed: external access is not approved, or registration is paused. Nothing can be sent.'}
      </p>
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={busy !== null} onClick={() => void act('import', () => api.founderWaitlistImport())} className={buttonClass('secondary', 'sm')}>
          {busy === 'import' ? 'Importing…' : 'Import verified applicants'}
        </button>
        {o.recruitment !== undefined && o.recruitment !== null && (
          <button type="button" disabled={busy !== null} onClick={() => void act('recruitment', () => api.founderWaitlistRecruitment())} className={buttonClass('secondary', 'sm')}>
            {busy === 'recruitment' ? 'Reading…' : 'Read answers and counts'}
          </button>
        )}
        {waves ? null : !confirmSend ? (
          <button type="button" disabled={busy !== null || !o.maySend || approved === 0} onClick={() => setConfirmSend(true)} className={buttonClass('primary', 'sm')}>
            Send approved invitations ({approved})
          </button>
        ) : (
          <span className="flex flex-wrap items-center gap-2">
            <span className="text-body">Send {approved} personal invitation{approved === 1 ? '' : 's'} now?</span>
            <button type="button" disabled={busy !== null} onClick={() => void act('send', () => api.founderWaitlistSend())} className={buttonClass('primary', 'sm')}>
              {busy === 'send' ? 'Sending…' : 'Yes, send'}
            </button>
            <button type="button" onClick={() => setConfirmSend(false)} className={buttonClass('ghost', 'sm')}>
              Cancel
            </button>
          </span>
        )}
      </div>
      <p className="text-meta text-ink-600">
        Last import: {o.lastImportAt ? new Date(o.lastImportAt).toLocaleString() : 'never'}
        {o.pendingDeletions > 0 ? ` · ${o.pendingDeletions} deletion request(s) waiting to reach the waitlist (carried on the next import or send)` : ''}
        {o.pendingOutcomes > 0 ? ` · ${o.pendingOutcomes} invited outcome(s) waiting to reach the waitlist (carried on the next import or send)` : ''}
      </p>
      {result && (
        <p className="rounded-xl bg-paper px-3 py-2 text-body" data-testid="waitlist-result">
          {String(result.status) === 'replaced'
            ? Number(result.sent ?? 0) > 0 ? 'A new invitation was accepted by the email provider. The old link no longer works.' : 'A new invitation was created, but its email failed. It is retried on the next send.'
            : String(result.status) === 'not_eligible'
            ? 'Not replaced: the waitlist no longer confirms this person (withdrawn, consent or verification gone, or past retention).'
            : String(result.status) === 'deleted'
            ? Number(result.waitlist_deleted ?? 0) + Number(result.removed_here ?? 0) > 0 ? 'Deleted from the waitlist and from review.' : 'No one with that address was found.'
            : String(result.status) === 'read'
            ? `${Number(result.details_stored ?? 0)} application answer(s) read for ${Number(result.details_requested ?? 0)} applicant(s) under review · ${Number(result.summary_stored ?? 0) > 0 ? 'waitlist counts updated' : 'waitlist counts not available'}`
            : typeof result.wave_id === 'string'
            ? `Wave ${result.number}: ${result.members} of ${result.size_limit} places · ${result.status === 'draft' ? 'being assembled' : result.status === 'confirmed' ? 'confirmed' : 'cancelled'}`
            : String(result.status) === 'closed'
            ? 'Nothing was sent: invitations are closed.'
            : String(result.status) === 'email_not_configured'
              ? 'Nothing was sent: the email key is not set up for this project.'
              : Object.entries(RESULT_LABEL)
                  .filter(([k]) => Number(result[k] ?? 0) > 0)
                  .map(([k, label]) => `${result[k]} ${label}`)
                  .join(' · ') || 'Nothing new.'}
        </p>
      )}
      {error !== null && <Message tone="error">{messageFor(error)}</Message>}

      {waves && <ProgressFunnels recruitment={o.recruitment ?? null} waves={waves} invitations={inv} />}
      {o.recruitment && <RecruitmentDashboard recruitment={o.recruitment} invitations={inv} />}

      {waves && (
        <div role="tablist" aria-label="Applicants" className="flex gap-1 rounded-full bg-ink-100 p-1" data-testid="waitlist-tabs">
          {tabs.map(([id, label]) => (
            <button
              key={id}
              role="tab"
              type="button"
              aria-selected={tab === id}
              onClick={() => setTab(id)}
              className={`min-h-[38px] flex-1 rounded-full text-sm font-semibold transition-colors motion-reduce:transition-none ${tab === id ? 'bg-white text-brand-900 shadow-sm' : 'text-ink-600 hover:text-ink-900'}`}
            >
              {label}
            </button>
          ))}
        </div>
      )}
      {waves && tab === 'shortlist' && (
        <ShortlistView
          applicants={o.applicants}
          waves={waves}
          busy={busy}
          act={act}
          wave={(a, w, ids, v) => api.founderWaitlistWave(a, w, ids, v)}
          decide={(ids) => api.founderWaitlistDecide(ids, 'pending')}
        />
      )}
      {waves && tab === 'waves' && (
        <WavesView waves={waves} applicants={o.applicants} busy={busy} act={act} wave={(a, w, ids, v) => api.founderWaitlistWave(a, w, ids, v)} send={() => api.founderWaitlistSend()} />
      )}

      {(!waves || tab === 'review') && <>
      <h3 className="pt-2 font-semibold text-ink-900">Applicants under review ({o.applicants.length})</h3>
      {o.applicants.length === 0 ? (
        <p className="text-body text-ink-600">No applicants to review. Import to copy newly verified ones.</p>
      ) : (
        <>
          <div className="flex flex-wrap items-end gap-2">
            <label className="text-sm font-semibold text-ink-800">
              Cohort
              <select value={cohort} onChange={(e) => setCohort(e.target.value as typeof cohort)} className={input}>
                <option value="fan">Member</option>
                <option value="creator">Creator</option>
                <option value="tester">Tester</option>
              </select>
            </label>
            <button type="button" disabled={busy !== null || picked.length === 0} onClick={() => void act('approve', () => api.founderWaitlistDecide(picked, 'approved', cohort))} className={buttonClass('secondary', 'sm')}>
              {waves ? 'Shortlist selected' : 'Approve selected'} ({picked.length})
            </button>
            {o.recruitment && (
              <button type="button" disabled={busy !== null || picked.length === 0} onClick={() => void act('defer', () => api.founderWaitlistDecide(picked, 'deferred'))} className={buttonClass('ghost', 'sm')}>
                Defer selected
              </button>
            )}
            <button type="button" disabled={busy !== null || picked.length === 0} onClick={() => void act('decline', () => api.founderWaitlistDecide(picked, 'declined'))} className={buttonClass('ghost', 'sm')}>
              Decline selected
            </button>
            <button type="button" disabled={busy !== null || picked.length === 0} onClick={() => void act('reset', () => api.founderWaitlistDecide(picked, 'pending'))} className={buttonClass('ghost', 'sm')}>
              Back to undecided
            </button>
          </div>
          {o.recruitment && <ApplicantFilters value={filter} onChange={setFilter} countries={countries} shown={shown.length} total={o.applicants.length} />}
          <ul className="space-y-2" data-testid="waitlist-applicants">
            {shown.map((a) => (
              <li key={a.waitlistId} className="flex items-start gap-3 rounded-2xl bg-paper px-4 py-3">
                <input type="checkbox" className="mt-1 h-5 w-5" aria-label={`Select ${a.email}`} checked={picked.includes(a.waitlistId)} onChange={() => toggle(a.waitlistId)} />
                <div className="min-w-0 flex-1">
                  <p className="break-all font-semibold text-ink-900">{a.email}</p>
                  <p className="text-meta text-ink-600">
                    {[!a.participation && (a.groups.map((g) => GROUP_LABEL[g] ?? g).join(', ') || 'No group answers'),
                      !a.participation && a.intent && `wants to ${a.intent === 'both' ? 'create and discover' : a.intent}`,
                      a.platform && `${a.platform}${a.audienceBand ? ` (${a.audienceBand.replace('_', ' ')})` : ''}`, a.fromCreatorLink && 'from a creator link',
                      a.introducedByCreator && 'says a creator introduced them', `joined ${new Date(a.joinedAt).toLocaleDateString()}`]
                      .filter(Boolean).join(' · ')}
                  </p>
                  <ApplicantAnswers a={a} />
                  <p className="text-meta font-semibold text-ink-700">
                    {a.decision === 'approved'
                      ? waves ? `Shortlisted: ${a.cohort === 'fan' ? 'member' : a.cohort}` : `Approved: ${a.cohort === 'fan' ? 'member' : a.cohort}${o.recruitment ? ' (shortlisted)' : ''}`
                      : a.decision === 'declined'
                        ? 'Declined (recorded on the next import or send)'
                        : a.decision === 'deferred'
                          ? 'Deferred (not now: offered again after this copy is removed)'
                          : o.recruitment ? 'Under review' : 'Undecided'}
                    {` · copy removed ${new Date(a.expiresAt).toLocaleDateString()}`}
                  </p>
                  {forgetting === a.waitlistId ? (
                    <span className="mt-1 flex flex-wrap items-center gap-2 text-meta">
                      Delete this applicant here and on the waitlist?
                      <button type="button" onClick={() => void act('forget', () => api.founderWaitlistForget(a.waitlistId))} className={buttonClass('secondary', 'sm')}>
                        Yes, delete
                      </button>
                      <button type="button" onClick={() => setForgetting(null)} className={buttonClass('ghost', 'sm')}>
                        Cancel
                      </button>
                    </span>
                  ) : (
                    <button type="button" onClick={() => setForgetting(a.waitlistId)} className="mt-1 text-meta underline">
                      Delete on request
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
      </>}

      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          if (forgetEmail.trim()) void act('forget-email', () => api.founderWaitlistForgetEmail(forgetEmail)).then(() => setForgetEmail(''))
        }}
      >
        <label className="text-sm font-semibold text-ink-800">
          Delete a waitlist applicant by email
          <input type="email" value={forgetEmail} onChange={(e) => setForgetEmail(e.target.value)} placeholder="name@example.com" className={input} />
        </label>
        <button type="submit" disabled={busy !== null || !forgetEmail.trim()} className={buttonClass('secondary', 'sm')}>
          {busy === 'forget-email' ? 'Deleting…' : 'Delete everywhere'}
        </button>
      </form>

      <h3 className="pt-2 font-semibold text-ink-900">Invitations from the waitlist</h3>
      <dl className="grid grid-cols-2 gap-2 text-body sm:grid-cols-4" data-testid="waitlist-counts">
        {[
          ['Accepted by the email provider', inv.providerAccepted],
          ['Delivery confirmed', inv.delivered],
          ['Awaiting delivery confirmation', inv.awaitingConfirmation],
          ['Failed or bounced', inv.failed + inv.bounced],
          ['Invitation accepted', inv.accepted],
          ['Onboarded', inv.onboarded],
          ['Open', inv.open],
          ['Expired', inv.expired],
          ['Replaced', inv.replaced],
          ['Invitation accepted of delivered', pct(inv.accepted, inv.delivered)],
          ['Onboarded of accepted', pct(inv.onboarded, inv.accepted)],
        ].map(([k, v]) => (
          <div key={String(k)} className="rounded-xl bg-paper px-3 py-2">
            <dt className="text-caption text-ink-600">{k}</dt>
            <dd className="font-semibold text-ink-900">{v}</dd>
          </div>
        ))}
      </dl>
      {inv.complained > 0 && <p className="text-meta text-ink-600">{inv.complained} recipient(s) marked the email as spam.</p>}
      {inv.fromCreatorLinks > 0 && <p className="text-meta text-ink-600">{inv.fromCreatorLinks} came through a creator's link.</p>}
      {o.recent.length > 0 && (
        <ul className="space-y-1 text-meta" data-testid="waitlist-recent">
          {o.recent.map((r) => (
            <li key={r.id} className="break-all">
              {r.email} · {STATUS_LABEL[r.status] ?? r.status}
              {r.error ? ` (${r.error.replace(/_/g, ' ')})` : ''} · {new Date(r.createdAt).toLocaleDateString()}
              {r.replaceable && (
                <button type="button" disabled={busy !== null || !o.maySend} onClick={() => void act('replace', () => api.founderWaitlistReplace(r.id))} className="ml-2 underline">
                  Send a new invitation
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </Panel>
  )
}

// ---------------------------------------------------------------------------
// The official account (20261225000000): publishing as Splitpost, founder
// only. Every step is a founder-only database function that checks and
// records it (ops.official_actions); this panel only calls them. Counts only:
// it never shows who received or dismissed anything.

const COHORTS: Array<{ value: OfficialCohort; label: string }> = [
  { value: 'creator', label: 'Creators' },
  { value: 'fan', label: 'Fans' },
  { value: 'tester', label: 'Testers' },
  { value: 'founder', label: 'Founder' },
]

export function audienceSummary(a: OfficialAudience): string {
  const parts: string[] = []
  if (a.cohorts && a.cohorts.length > 0) parts.push(a.cohorts.map((c) => COHORTS.find((x) => x.value === c)?.label ?? c).join(', '))
  if (a.minMemberDays !== undefined) parts.push(`members for at least ${a.minMemberDays} days`)
  if (a.maxMemberDays !== undefined) parts.push(`members for at most ${a.maxMemberDays} days`)
  if (a.onboarding) parts.push(a.onboarding === 'complete' ? 'setup complete' : 'setup not complete')
  return parts.length > 0 ? parts.join(' · ') : 'Everyone who follows Splitpost'
}

const ACTION_LABEL: Record<string, string> = {
  account_set_up: 'Account set up',
  account_refreshed: 'Account setup run again',
  published: 'Published',
  edited: 'Edited',
  withdrawn: 'Withdrawn',
}

export function OfficialPanel() {
  const api = useAppApi()
  const [s, setS] = useState<FounderOfficial | null | undefined>(undefined)
  const [error, setError] = useState<unknown>(null)
  const load = () =>
    api.founderOfficial().then(
      (x) => (setS(x), setError(null)),
      (e) => (setError(e), setS(null)),
    )
  useEffect(() => {
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api])
  if (s === undefined) return <Spinner label="Loading the official account…" />
  if (!s) return error ? <Message tone="error">{messageFor(error)}</Message> : null
  const live = s.posts.filter((p) => !p.withdrawnAt)
  return (
    <Panel title="Official account and announcements" testId="official-panel">
      <p className="text-body text-ink-700">
        Publish as Splitpost. Official posts reach members only in the labelled <strong>From Splitpost</strong> space at the top of Home, never in
        their chronological feed, and never earn points or count towards anyone's goals. Every action is recorded.
      </p>
      {!s.setUp || !s.account ? (
        <Message tone="info">
          The official account isn't set up yet. Create an account used only for Splitpost, then run the owner-only setup in the SQL Editor (see
          docs/design/ux-004/UX-004-05-official.md).
        </Message>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-paper px-4 py-3">
            <Avatar name={s.account.displayName} hue={0} src={OFFICIAL_AVATAR} size={40} />
            <div className="min-w-0 flex-1">
              <p className="flex flex-wrap items-center gap-1.5 font-semibold text-ink-900">
                {s.account.displayName}
                <span className="inline-flex items-center gap-1 rounded-full bg-brand-600 px-1.5 py-px text-caption font-semibold text-white">
                  <BadgeCheck className="h-3.5 w-3.5" aria-hidden="true" /> Official
                </span>
              </p>
              <p className="text-meta text-ink-600">@{s.account.username}</p>
            </div>
            <dl className="grid grid-cols-3 gap-3 text-meta" data-testid="official-counts">
              {[
                ['Followers', s.account.followers],
                ['Followed at setup', s.account.automaticFollows],
                ['Eligible now', s.eligible],
              ].map(([k, v]) => (
                <div key={String(k)}>
                  <dt className="text-ink-600">{k}</dt>
                  <dd className="font-display text-lg font-extrabold tabular-nums text-ink-900">{v}</dd>
                </div>
              ))}
            </dl>
          </div>
          <OfficialComposer hasWelcome={live.some((p) => p.kind === 'welcome')} onPublished={load} />
          <h3 className="pt-2 font-display text-base font-bold text-ink-900">Official posts</h3>
          {s.posts.length === 0 ? (
            <p className="text-body text-ink-600">Nothing published yet.</p>
          ) : (
            <ul className="space-y-2" data-testid="official-posts">
              {s.posts.map((p) => (
                <OfficialPostRow key={p.id} post={p} onChanged={load} />
              ))}
            </ul>
          )}
          {s.actions.length > 0 && (
            <>
              <h3 className="pt-2 font-display text-base font-bold text-ink-900">Recorded actions</h3>
              <ul className="space-y-1 text-meta text-ink-700" data-testid="official-actions">
                {s.actions.slice(0, 10).map((a) => (
                  <li key={a.id}>
                    {new Date(a.occurredAt).toLocaleString()} · {ACTION_LABEL[a.action] ?? a.action}
                    {a.kind ? ` (${a.kind === 'welcome' ? 'welcome post' : 'announcement'}${a.mediaKind ? `, ${a.mediaKind}` : ''})` : ''}
                    {a.action === 'published' && a.kind === 'announcement' && a.recipients !== null ? ` · sent to ${a.recipients}` : ''}
                  </li>
                ))}
              </ul>
            </>
          )}
        </>
      )}
    </Panel>
  )
}

function OfficialComposer({ hasWelcome, onPublished }: { hasWelcome: boolean; onPublished: () => Promise<void> }) {
  const api = useAppApi()
  const [mode, setMode] = useState<'all' | 'selected'>('all')
  const [cohorts, setCohorts] = useState<OfficialCohort[]>([])
  const [minDays, setMinDays] = useState('')
  const [maxDays, setMaxDays] = useState('')
  const [onboarding, setOnboarding] = useState<'' | 'complete' | 'incomplete'>('')
  const [welcome, setWelcome] = useState(false)
  const [count, setCount] = useState<number | null>(null)
  const [countError, setCountError] = useState<unknown>(null)
  const [done, setDone] = useState<string | null>(null)
  const audience: OfficialAudience =
    mode === 'all' || welcome
      ? {}
      : {
          ...(cohorts.length > 0 ? { cohorts } : {}),
          ...(minDays.trim() !== '' ? { minMemberDays: Number(minDays) } : {}),
          ...(maxDays.trim() !== '' ? { maxMemberDays: Number(maxDays) } : {}),
          ...(onboarding ? { onboarding } : {}),
        }
  const key = JSON.stringify(audience)
  useEffect(() => {
    if (welcome) return
    let live = true
    const t = setTimeout(() => {
      api.founderOfficialAudienceCount(JSON.parse(key) as OfficialAudience).then(
        (n) => live && (setCount(n), setCountError(null)),
        (e) => live && (setCount(null), setCountError(e)),
      )
    }, 250)
    return () => {
      live = false
      clearTimeout(t)
    }
  }, [api, key, welcome])
  const groupId = useId()
  return (
    <div className="space-y-3 rounded-2xl border border-ink-100 p-4" data-testid="official-composer">
      <h3 className="font-display text-base font-bold text-ink-900">New official post</h3>
      <fieldset className="space-y-2">
        <legend className="text-body font-semibold text-ink-900">Who gets it in their From Splitpost space</legend>
        <div className="flex flex-wrap gap-x-4 text-body">
          <label className="inline-flex min-h-11 items-center gap-2">
            <input type="radio" name={`${groupId}-mode`} checked={mode === 'all' && !welcome} disabled={welcome} onChange={() => setMode('all')} />
            Everyone who follows Splitpost
          </label>
          <label className="inline-flex min-h-11 items-center gap-2">
            <input type="radio" name={`${groupId}-mode`} checked={mode === 'selected' && !welcome} disabled={welcome} onChange={() => setMode('selected')} />
            A selected audience
          </label>
        </div>
        {mode === 'selected' && !welcome && (
          <div className="grid gap-3 rounded-xl bg-paper p-3 sm:grid-cols-2" data-testid="official-audience">
            <fieldset className="sm:col-span-2">
              <legend className="text-meta font-semibold text-ink-800">Cohort (none chosen: every cohort)</legend>
              <div className="mt-1 flex flex-wrap gap-x-4">
                {COHORTS.map((c) => (
                  <label key={c.value} className="inline-flex min-h-11 items-center gap-2 text-body">
                    <input
                      type="checkbox"
                      checked={cohorts.includes(c.value)}
                      onChange={(e) => setCohorts((xs) => (e.target.checked ? [...xs, c.value] : xs.filter((x) => x !== c.value)))}
                    />
                    {c.label}
                  </label>
                ))}
              </div>
            </fieldset>
            <label className="text-meta font-semibold text-ink-800">
              Member for at least (days)
              <input className={input} inputMode="numeric" value={minDays} onChange={(e) => setMinDays(e.target.value.replace(/\D/g, '').slice(0, 4))} />
            </label>
            <label className="text-meta font-semibold text-ink-800">
              Member for at most (days)
              <input className={input} inputMode="numeric" value={maxDays} onChange={(e) => setMaxDays(e.target.value.replace(/\D/g, '').slice(0, 4))} />
            </label>
            <label className="text-meta font-semibold text-ink-800 sm:col-span-2">
              First-time setup
              <select className={input} value={onboarding} onChange={(e) => setOnboarding(e.target.value as '' | 'complete' | 'incomplete')}>
                <option value="">Either</option>
                <option value="complete">Complete</option>
                <option value="incomplete">Not complete</option>
              </select>
            </label>
            <p className="text-caption text-ink-600 sm:col-span-2">
              Only these approved criteria can be used. Interests, beliefs, activity and other personal attributes are never available.
            </p>
          </div>
        )}
        {!hasWelcome && (
          <label className="inline-flex min-h-11 items-center gap-2 text-body">
            <input type="checkbox" checked={welcome} onChange={(e) => setWelcome(e.target.checked)} />
            Make this the welcome post (shown to each new member when they finish setup)
          </label>
        )}
        <p className="text-body font-semibold text-ink-900" aria-live="polite" data-testid="official-reach">
          {welcome
            ? 'Delivered to each new member when they finish setup.'
            : countError !== null
              ? messageFor(countError)
              : count === null
                ? 'Counting…'
                : `Reaches ${count} ${count === 1 ? 'member' : 'members'} now`}
        </p>
      </fieldset>
      <PostComposer
        allowText
        label="Official post"
        placeholder="Write an update from Splitpost…"
        onPost={async ({ text, requestId, photo, video }) => {
          setDone(null)
          const r = await api.founderOfficialPublish({
            body: text,
            requestId,
            audience,
            mediaId: video?.uploadId ?? photo?.uploadId,
            mediaDescription: photo?.description,
            welcome,
          })
          setDone(welcome ? 'Published as the welcome post.' : `Published. Sent to ${r.recipients} ${r.recipients === 1 ? 'member' : 'members'}.`)
          setWelcome(false)
          await onPublished()
        }}
      />
      {done && (
        <p className="flex items-center gap-1.5 text-body font-semibold text-success" role="status">
          <Check className="h-4 w-4" aria-hidden="true" /> {done}
        </p>
      )}
    </div>
  )
}

function OfficialPostRow({ post, onChanged }: { post: FounderOfficialPost; onChanged: () => Promise<void> }) {
  const api = useAppApi()
  const [mode, setMode] = useState<'view' | 'edit' | 'withdraw'>('view')
  const [body, setBody] = useState(post.body)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  async function run(f: () => Promise<void>) {
    setBusy(true)
    setError(null)
    try {
      await f()
      setMode('view')
      await onChanged()
    } catch (e) {
      setError(e)
    } finally {
      setBusy(false)
    }
  }
  const excerpt = post.body.length > 160 ? `${post.body.slice(0, 160)}…` : post.body
  return (
    <li className="rounded-xl bg-paper px-3 py-2 text-body" data-testid="official-post">
      <p className="flex flex-wrap items-center gap-1.5 text-caption font-semibold uppercase tracking-wide text-ink-600">
        {post.kind === 'welcome' ? 'Welcome post' : 'Announcement'}
        {post.mediaKind && <span>· {post.mediaKind}</span>}
        {post.withdrawnAt && <span className="text-danger">· Withdrawn</span>}
        {post.hidden && <span className="text-danger">· Hidden by moderation</span>}
      </p>
      {mode === 'edit' ? (
        <label className="mt-1 block text-meta font-semibold text-ink-800">
          Text
          <textarea className={`${input} min-h-28 py-2`} value={body} maxLength={2000} onChange={(e) => setBody(e.target.value)} />
        </label>
      ) : (
        <p className="mt-1 whitespace-pre-wrap break-words text-ink-900">{excerpt || '(photo or video only)'}</p>
      )}
      <p className="mt-1 text-meta text-ink-600">
        {post.kind === 'welcome' ? `Delivered to ${post.recipients} new members` : `${audienceSummary(post.audience)} · sent to ${post.recipients}`} · dismissed by{' '}
        {post.dismissed} · {new Date(post.publishedAt).toLocaleDateString()}
        {post.editedAt ? ' · edited' : ''}
      </p>
      {mode === 'withdraw' && (
        <label className="mt-2 block text-meta font-semibold text-ink-800">
          Why it's being withdrawn (recorded)
          <input className={input} value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} />
        </label>
      )}
      {error !== null && <Message tone="error">{messageFor(error)}</Message>}
      {!post.withdrawnAt && (
        <div className="mt-2 flex flex-wrap gap-2">
          {mode === 'view' && (
            <>
              <button type="button" onClick={() => (setBody(post.body), setMode('edit'))} className={buttonClass('secondary', 'sm')}>
                Edit
              </button>
              <button type="button" onClick={() => setMode('withdraw')} className={buttonClass('secondary', 'sm')}>
                Withdraw
              </button>
            </>
          )}
          {mode === 'edit' && (
            <>
              <button type="button" disabled={busy} onClick={() => void run(() => api.founderOfficialEdit(post.id, body))} className={buttonClass('primary', 'sm')}>
                {busy ? 'Saving…' : 'Save'}
              </button>
              <button type="button" disabled={busy} onClick={() => setMode('view')} className={buttonClass('secondary', 'sm')}>
                Cancel
              </button>
            </>
          )}
          {mode === 'withdraw' && (
            <>
              <button
                type="button"
                disabled={busy || reason.trim().length < 3}
                onClick={() => void run(() => api.founderOfficialWithdraw(post.id, reason.trim()))}
                className={buttonClass('danger', 'sm')}
              >
                {busy ? 'Withdrawing…' : 'Withdraw everywhere'}
              </button>
              <button type="button" disabled={busy} onClick={() => setMode('view')} className={buttonClass('secondary', 'sm')}>
                Keep
              </button>
            </>
          )}
        </div>
      )}
    </li>
  )
}
