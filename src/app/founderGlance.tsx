/**
 * SP-PRODUCT-005H dashboard glance (20270130300000): the top of the founder dashboard. Four verdicts (Growing, Healthy,
 * Economically sustainable, Needs attention), each with a status in words and a symbol (never colour alone), one number
 * with its trend against the previous period, and a one-line reason; Needs attention lists up to three items, each
 * linking to its section below. Then the overview sections: acquisition and activation, active members and retention,
 * creators and supporters, simulated Connection Points against the engine's issuance limits, Cliques, referrals and
 * suspicious activity, waitlist and invitations.
 *
 * Activity figures count genuine members only (every section says so); founder, tester, test, sample and excluded
 * accounts stay out, as on the rest of the founder dashboard. Connection Points are simulated (Staging live_points) and
 * labelled so. Founder only (app_founder_glance), aggregates only. Renders nothing on a database without the function
 * (member Production) or while founder_intelligence is off (the panel says so). Mobile first: one column at 360 px.
 */
import { useEffect, useState, type ReactNode } from 'react'
import { Message, Spinner } from '../public/auth/AuthUi'
import { messageFor } from './api'
import { useAppApi } from './AppApiContext'
import { Bars, Columns, Tiles, fmt, ratio } from './founderCharts'
import { change, share, type FounderGlance, type GlanceStatus, type Population, type Verdict } from './founderGlanceModel'
import type { IntelligencePeriod } from './founderIntelligenceModel'

const pct = (s: number | null) => (s === null ? '–' : `${Math.round(s * 100)}%`)
const cad = (cents: number) => (cents / 100).toLocaleString('en-CA', { style: 'currency', currency: 'CAD' })
const PERIOD_LABEL: Record<number, string> = { 7: '7 days', 28: '28 days', 90: '90 days', 365: '12 months' }
const BUCKET_LABEL = (days: number) => (days <= 28 ? 'per day' : days <= 90 ? 'per week' : 'per month')

const STATUS: Record<GlanceStatus, { label: string; icon: string; tone: string }> = {
  on_track: { label: 'On track', icon: '✓', tone: 'bg-success-tint text-success' },
  watch: { label: 'Watch', icon: '!', tone: 'bg-warning-tint text-warning' },
  act: { label: 'Act', icon: '✕', tone: 'bg-danger-tint text-danger' },
}

function StatusPill({ status, testId }: { status: GlanceStatus; testId?: string }) {
  const s = STATUS[status]
  return (
    <span className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-micro font-bold uppercase tracking-[0.04em] ${s.tone}`} data-testid={testId}>
      <span aria-hidden="true">{s.icon}</span>
      {s.label}
    </span>
  )
}

function PopulationBadge() {
  return <span className="inline-flex rounded-full bg-brand-50 px-2 py-0.5 text-micro font-bold uppercase tracking-[0.04em] text-brand-700">Genuine</span>
}
function SimulatedBadge() {
  return <span className="inline-flex rounded-full bg-sp-secondary-tint px-2 py-0.5 text-micro font-bold uppercase tracking-[0.04em] text-ink-800">Simulated CP</span>
}

/** The verdict's number, as the founder reads it. */
function verdictValue(v: Verdict): string {
  if (v.value === null) return '–'
  return v.metric === 'retention_rate' ? pct(v.value) : fmt(v.value)
}

/** The trend against the previous period, in words with an arrow (never colour alone). */
export function trendText(v: Verdict): string {
  if (v.value === null || v.previous === null) return 'No previous figure'
  if (v.metric === 'retention_rate') {
    const pts = Math.round((v.value - v.previous) * 100)
    return pts === 0 ? `Level with ${pct(v.previous)} before` : `${pts > 0 ? '▲ up' : '▼ down'} ${Math.abs(pts)} pts on ${pct(v.previous)} before`
  }
  const c = change(v.value, v.previous)
  if (c === null) return v.value === 0 ? 'None before either' : `▲ up from 0 before`
  const p = Math.round(c * 100)
  return p === 0 ? `Level with ${fmt(v.previous)} before` : `${p > 0 ? '▲ up' : '▼ down'} ${Math.abs(p)}% on ${fmt(v.previous)} before`
}

const VERDICTS: Array<{ key: 'growing' | 'healthy' | 'sustainable' | 'attention'; title: string; unit: (v: Verdict) => string }> = [
  { key: 'growing', title: 'Growing', unit: () => 'new members' },
  { key: 'healthy', title: 'Healthy', unit: () => 'of active members came back' },
  { key: 'sustainable', title: 'Economically sustainable', unit: () => 'simulated CP issued' },
  { key: 'attention', title: 'Needs attention', unit: () => 'review signals' },
]

function GlanceHeader({ p }: { p: Population }) {
  const g = p.glance
  return (
    <section aria-labelledby="fi-glance-title" className="grid gap-2" data-testid="fi-glance">
      <div className="flex flex-wrap items-center gap-2">
        <h3 id="fi-glance-title" className="font-display text-base font-extrabold text-ink-900">
          At a glance
        </h3>
        <PopulationBadge />
      </div>
      <ul className="m-0 grid list-none grid-cols-1 gap-2 p-0 sm:grid-cols-2 xl:grid-cols-4">
        {VERDICTS.map(({ key, title, unit }) => {
          const v = g[key]
          return (
            <li key={key} className="grid min-w-0 content-start gap-1 rounded-[18px] border border-hairline bg-card p-3.5" data-testid={`fi-verdict-${key}`}>
              <div className="flex items-start justify-between gap-2">
                <h4 className="min-w-0 text-sm font-bold text-ink-800 wrap-anywhere">{title}</h4>
                <StatusPill status={v.status} testId={`fi-verdict-${key}-status`} />
              </div>
              <p className="m-0 flex flex-wrap items-baseline gap-x-1.5">
                <span className="font-display text-2xl font-extrabold tabular-nums text-ink-900" data-testid={`fi-verdict-${key}-value`}>
                  {verdictValue(v)}
                </span>
                <span className="text-meta text-ink-600">{unit(v)}</span>
              </p>
              <p className="m-0 text-meta tabular-nums text-ink-700" data-testid={`fi-verdict-${key}-trend`}>
                {trendText(v)}
              </p>
              <p className="m-0 text-meta text-ink-800 wrap-anywhere" data-testid={`fi-verdict-${key}-reason`}>
                {v.section && key !== 'attention' ? (
                  <a href={`#fi-section-${v.section}`} className="text-sp-link underline-offset-2 hover:underline">
                    {v.reason}
                  </a>
                ) : (
                  v.reason
                )}
              </p>
              {key === 'attention' && g.attention.items.length > 0 && (
                <ol className="m-0 mt-1 grid list-none gap-1.5 p-0" data-testid="fi-attention-items">
                  {g.attention.items.map((i) => (
                    <li key={i.key} className="flex min-w-0 items-start gap-2" data-testid={`fi-attention-${i.key}`}>
                      <StatusPill status={i.status} />
                      {i.section ? (
                        <a href={`#fi-section-${i.section}`} className="min-w-0 text-meta text-sp-link underline-offset-2 wrap-anywhere hover:underline">
                          {i.text}
                        </a>
                      ) : (
                        <span className="min-w-0 text-meta text-ink-800 wrap-anywhere">{i.text}</span>
                      )}
                    </li>
                  ))}
                  {g.attention.total > g.attention.items.length && (
                    <li className="text-meta text-ink-600">and {fmt(g.attention.total - g.attention.items.length)} more below</li>
                  )}
                </ol>
              )}
            </li>
          )
        })}
      </ul>
    </section>
  )
}

function GSection({ id, title, simulated, children }: { id: string; title: string; simulated?: boolean; children: ReactNode }) {
  return (
    <section
      id={`fi-section-${id}`}
      aria-labelledby={`fi-g-${id}`}
      className="grid min-w-0 scroll-mt-4 gap-2.5 rounded-[18px] border border-hairline bg-card p-3.5"
      data-testid={`fi-section-${id}`}
    >
      <div className="flex flex-wrap items-center gap-2">
        <h3 id={`fi-g-${id}`} className="font-display text-base font-extrabold leading-snug text-ink-900">
          {title}
        </h3>
        <PopulationBadge />
        {simulated && <SimulatedBadge />}
      </div>
      {children}
    </section>
  )
}

const vs = (now: number, before: number) => `${fmt(now)} (${fmt(before)} before)`
const AGE_LABEL = (from: number, to: number | null) => (to === null ? `${fmt(from)} days and over` : from === 0 ? `Under ${fmt(to + 1)} days` : `${fmt(from)} to ${fmt(to)} days`)
const KIND_LABEL: Record<string, string> = {
  reciprocal_engagement: 'Reciprocal engagement',
  pair_concentration: 'Pair concentration',
  referral_lockstep: 'Referral lockstep',
  repetitive_content: 'Repetitive content',
  artificial_playback: 'Artificial playback',
  consumption_velocity: 'Consumption velocity',
  viewer_daily: 'Viewer daily alert',
  pair_daily: 'Pair daily alert',
  creator_received: 'Creator received alert',
}
const DECISION_LABEL: Record<string, string> = { pending: 'Awaiting your decision', approved: 'Approved', declined: 'Declined' }
const PARTICIPATION_LABEL: Record<string, string> = { creating: 'Creating', supporting: 'Supporting', both: 'Both', exploring: 'Exploring', not_given: 'Not given' }

function Overview({ r, p }: { r: FounderGlance; p: Population }) {
  const days = r.days
  const ac = p.activity
  const av = p.activation
  const en = p.engagement
  const pt = p.points
  const q = pt.qualification
  const cl = p.cliques
  const rf = p.referrals
  const sg = p.signals
  const wl = p.waitlist
  const l = r.limits
  const bucket = BUCKET_LABEL(days)
  return (
    <div className="grid min-w-0 gap-3">
      <GSection id="acquisition" title="Acquisition and activation">
        <Tiles
          items={[
            ['New members', fmt(p.acquisition.signupsPeriod), 'fi-g-signups'],
            ['Verified email', fmt(p.acquisition.verifiedPeriod), 'fi-g-verified'],
            ['By referral', fmt(p.acquisition.byRoute.referral), 'fi-g-by-referral'],
            ['By invitation', fmt(p.acquisition.byRoute.invitation), 'fi-g-by-invitation'],
          ]}
        />
        <p className="m-0 text-meta text-ink-700" data-testid="fi-g-activation">
          {fmt(av.activatedPeriod)} of {fmt(av.newPeriod)} new members ({ratio(av.activatedPeriod, av.newPeriod)}) did something within {fmt(av.windowDays)} days of joining
          (previous period: {fmt(av.activatedPrevious)} of {fmt(av.newPrevious)}, {ratio(av.activatedPrevious, av.newPrevious)}).
          {av.stillInWindow > 0 ? ` ${fmt(av.stillInWindow)} joined in the last ${fmt(av.windowDays)} days and may still activate.` : ''} New members previous period:{' '}
          {fmt(p.acquisition.signupsPrevious)}.
        </p>
        <Columns
          testId="fi-g-signups-chart"
          label={`New members ${bucket}`}
          points={p.acquisition.series.map((s) => ({ key: s.start, value: s.signups, title: `${s.start}: ${fmt(s.signups)} new members` }))}
        />
      </GSection>

      <GSection id="active" title="Active members and retention">
        <Tiles
          items={[
            [`Active, last ${PERIOD_LABEL[days] ?? `${days} days`}`, fmt(ac.activePeriod), 'fi-g-active'],
            ['Active, last 7 days', fmt(ac.weeklyActive), 'fi-g-wau'],
            ['Active, last 30 days', fmt(ac.monthlyActive), 'fi-g-mau'],
            ['Came back', pct(share(ac.retained, ac.activePrevious)), 'fi-g-retention'],
          ]}
        />
        <p className="m-0 text-meta text-ink-700" data-testid="fi-g-retention-text">
          {fmt(ac.retained)} of {fmt(ac.activePrevious)} members active in the previous period were active again ({ratio(ac.retained, ac.activePrevious)}; the period before:{' '}
          {ratio(ac.retainedPrevious, ac.activeBeforePrevious)}). Weekly to monthly active: {ratio(ac.weeklyActive, ac.monthlyActive)}. Active means any post, like, comment,
          reaction, follow, Clique join or qualified view (simply opening a post does not count).
        </p>
        <Columns
          testId="fi-g-active-chart"
          label={`Active members ${bucket}`}
          points={ac.series.map((s) => ({ key: s.start, value: s.active, title: `${s.start}: ${fmt(s.active)} active members` }))}
        />
      </GSection>

      <GSection id="engagement" title="Creators and supporters">
        <Tiles
          items={[
            ['Creators publishing', vs(en.creatorsPeriod, en.creatorsPrevious), 'fi-g-creators'],
            ['Supporters', vs(en.supportersPeriod, en.supportersPrevious), 'fi-g-supporters'],
            ['Both', fmt(en.bothPeriod), 'fi-g-both'],
            ['Qualified engagements', vs(en.qualifiedEngagementsPeriod, en.qualifiedEngagementsPrevious), 'fi-g-qe'],
          ]}
        />
        <p className="m-0 text-meta text-ink-700" data-testid="fi-g-engagement">
          {fmt(en.postsPeriod)} posts ({fmt(en.postsPrevious)} the previous period), {fmt(en.reactionsPeriod)} reactions, {fmt(en.commentsPeriod)} comments and{' '}
          {fmt(en.likesPeriod)} likes. Supporters view, like, comment on or react to another member's post, follow, join a Clique or make a qualified view.
        </p>
      </GSection>

      <GSection id="points" title="Connection Points and economic exposure" simulated>
        <Tiles
          items={[
            ['Simulated CP issued', vs(pt.issuedPeriod, pt.issuedPrevious), 'fi-g-cp'],
            ['All time', fmt(pt.issuedAllTime), 'fi-g-cp-all'],
            ['Members earning', fmt(pt.membersEarning), 'fi-g-cp-members'],
            ['Pending review', fmt(pt.pendingNow), 'fi-g-cp-pending'],
          ]}
        />
        <Bars
          testId="fi-g-cp-sides"
          unit=" CP"
          rows={[
            { label: 'Supporter side', value: pt.bySide.supporter },
            { label: 'Creator side', value: pt.bySide.creator },
            { label: 'Other', value: pt.bySide.other },
          ]}
        />
        <p className="m-0 text-meta font-semibold text-ink-800">Journey to {fmt(q.threshold)} CP</p>
        <Bars
          testId="fi-g-journey"
          unit=" members"
          rows={[
            { label: `Reached ${fmt(q.threshold)} CP`, value: q.reached },
            { label: 'Halfway or more', value: q.halfway },
            { label: 'Started', value: q.started },
            { label: 'No CP yet', value: q.none },
          ]}
        />
        <p className="m-0 text-meta text-ink-700" data-testid="fi-g-exposure">
          Top 10% of earners hold {pct(pt.top10Share)} of this period's CP. Simulated pool {cad(pt.poolPeriodCents)} this period, so 1,000 CP would be worth{' '}
          {pt.valuePer1000CpCents === null ? '–' : cad(pt.valuePer1000CpCents)}. Median balance among members with CP: {q.medianBalance === null ? '–' : `${fmt(q.medianBalance)} CP`}.
          Simulated only: nothing is redeemable or paid.
        </p>
        <p className="m-0 text-meta text-ink-700" data-testid="fi-g-limits">
          Issuance limits (every account, as the engine counts): busiest day {l.peakDay ?? '–'} with {fmt(l.peakEngagements)} qualified engagements, {pct(l.peakShare)} of its
          platform ceiling ({l.peakLimit === null ? 'off' : fmt(l.peakLimit)}; at least {l.platformFloor === null ? '–' : fmt(l.platformFloor)}, or{' '}
          {l.platformMultiple === null ? '–' : fmt(l.platformMultiple)} times the trailing {l.baselineDays === null ? '–' : fmt(l.baselineDays)}-day daily average). Today{' '}
          {fmt(l.todayEngagements)} of {l.todayLimit === null ? '–' : fmt(l.todayLimit)}. Creator review alerts {fmt(l.creatorAlertsPeriod)} (alert floor{' '}
          {l.creatorAlertFloor === null ? '–' : fmt(l.creatorAlertFloor)} a day); ceiling refusals {fmt(l.ceilingRefusalsPeriod)}.
        </p>
        <Columns
          testId="fi-g-cp-chart"
          label={`Simulated CP issued ${bucket}`}
          points={pt.series.map((s) => ({ key: s.start, value: s.points, title: `${s.start}: ${fmt(s.points)} simulated CP` }))}
        />
      </GSection>

      <GSection id="cliques" title="Clique growth and relationship depth">
        <Tiles
          items={[
            ['Memberships now', vs(cl.membershipsNow, cl.membershipsAtStart), 'fi-g-cliques-now'],
            ['Creators with a Clique', fmt(cl.creatorsWithClique), 'fi-g-cliques-creators'],
            ['Joined', vs(cl.joinedPeriod, cl.joinedPrevious), 'fi-g-cliques-joined'],
            ['Left', vs(cl.leftPeriod, cl.leftPrevious), 'fi-g-cliques-left'],
          ]}
        />
        <p className="m-0 text-meta text-ink-700" data-testid="fi-g-cliques">
          {fmt(cl.membersInCliques)} members are in at least one Clique, {cl.creatorsWithClique > 0 ? fmt(Math.round((cl.membershipsNow / cl.creatorsWithClique) * 10) / 10) : '–'} a
          Clique on average. {fmt(cl.engagedPeriod)} of {fmt(cl.membershipsNow)} memberships ({ratio(cl.engagedPeriod, cl.membershipsNow)}) had a qualified view this period.
        </p>
        <p className="m-0 text-meta font-semibold text-ink-800">Memberships by age</p>
        <Bars testId="fi-g-cliques-age" unit=" memberships" rows={cl.byAge.map((a) => ({ label: AGE_LABEL(a.fromDays, a.toDays), value: a.memberships }))} />
        {Object.keys(cl.byMultiplier).length > 0 && (
          <>
            <p className="m-0 text-meta font-semibold text-ink-800">Memberships by relationship multiplier (latest award)</p>
            <Bars
              testId="fi-g-cliques-multiplier"
              unit=" memberships"
              rows={Object.entries(cl.byMultiplier)
                .sort(([a], [b]) => (a === 'none' ? 1 : b === 'none' ? -1 : Number(a) - Number(b)))
                .map(([k, v]) => ({ label: k === 'none' ? 'No award yet' : `${k}×`, value: v }))}
            />
          </>
        )}
      </GSection>

      <GSection id="signals" title="Referrals and suspicious activity">
        <Tiles
          items={[
            ['Referral joins', vs(rf.joinedPeriod, rf.joinedPrevious), 'fi-g-ref-joined'],
            ['Activated', fmt(rf.activatedPeriod), 'fi-g-ref-activated'],
            ['Largest referrer share', pct(rf.topReferrerShare), 'fi-g-ref-top'],
            ['Suspicious referrals', fmt(rf.lockstepFlagsPeriod + rf.escalationsPeriod), 'fi-g-ref-suspicious'],
          ]}
        />
        <p className="m-0 text-meta text-ink-700" data-testid="fi-g-referrals">
          {fmt(rf.referrersPeriod)} members referred; {fmt(rf.verifiedPeriod)} joiners verified their email. {fmt(rf.pointsPeriod)} simulated CP for referrals,{' '}
          {fmt(rf.pending)} pending, {fmt(rf.reversedPeriod)} reversed. {fmt(rf.lockstepFlagsPeriod)} lockstep flags and {fmt(rf.escalationsPeriod)} escalations. The largest
          referrer's share is a share of joins: who it is is never shown.
        </p>
        <Tiles
          items={[
            ['Open holds', fmt(sg.openHolds), 'fi-g-holds'],
            ['Overdue holds', fmt(sg.overdueHolds), 'fi-g-overdue'],
            ['Closed cluster flags', fmt(sg.clusterFlagsOpen), 'fi-g-clusters'],
            ['Ceiling refusals', fmt(sg.ceilingRefusalsPeriod), 'fi-g-refusals'],
          ]}
        />
        <p className="m-0 text-meta text-ink-700" data-testid="fi-g-signals">
          Integrity flags {vs(sg.flagsPeriod, sg.flagsPrevious)}; review alerts {vs(sg.alertsPeriod, sg.alertsPrevious)}. Decide holds in Referrals and rewards.
        </p>
        {Object.keys({ ...sg.flagsByKind, ...sg.alertsByKind }).length > 0 && (
          <Bars
            testId="fi-g-signal-kinds"
            rows={Object.entries({ ...sg.flagsByKind, ...sg.alertsByKind }).map(([k, v]) => ({ label: KIND_LABEL[k] ?? k.replace(/_/g, ' '), value: v }))}
          />
        )}
      </GSection>

      <GSection id="waitlist" title="Waitlist and invitations">
        <Tiles
          items={[
            ['Applications', vs(wl.applications.period, wl.applications.previous), 'fi-g-wl-period'],
            ['In your review queue', fmt(wl.applications.total), 'fi-g-wl-total'],
            [`Waiting over ${fmt(wl.applications.waitingDays)} days`, fmt(wl.applications.waiting), 'fi-g-wl-waiting'],
            [`Expiring within ${fmt(wl.applications.expiringDays)} days`, fmt(wl.applications.expiringSoon), 'fi-g-wl-expiring'],
          ]}
        />
        <Bars testId="fi-g-wl-status" unit=" applications" rows={Object.entries(wl.applications.byDecision).map(([k, v]) => ({ label: DECISION_LABEL[k] ?? k, value: v }))} />
        {Object.keys(wl.applications.byParticipation).length > 0 && (
          <Bars
            testId="fi-g-wl-participation"
            unit=" applications"
            rows={Object.entries(wl.applications.byParticipation).map(([k, v]) => ({ label: PARTICIPATION_LABEL[k] ?? k, value: v }))}
          />
        )}
        <p className="m-0 text-meta text-ink-700" data-testid="fi-g-invitations">
          Invitations sent {vs(wl.invitations.sentPeriod, wl.invitations.sentPrevious)}, accepted {vs(wl.invitations.acceptedPeriod, wl.invitations.acceptedPrevious)};{' '}
          {fmt(wl.invitations.pending)} pending ({fmt(wl.invitations.waiting)} unanswered after {fmt(wl.invitations.waitingDays)} days), {fmt(wl.invitations.expired)} expired,{' '}
          {fmt(wl.invitations.deliveryFailedPeriod)} not delivered. {pct(wl.invitations.acceptanceRate)} of invitations sent were accepted. Waves:{' '}
          {fmt(wl.waves.confirmedMembers)} applicants in {fmt(wl.waves.confirmedWaves)} confirmed waves, {fmt(wl.waves.draftMembers)} in drafts. Withdrawn this period:{' '}
          {fmt(wl.applications.withdrawnPeriod)}.
        </p>
      </GSection>
    </div>
  )
}

/** The glance and overview, for the chosen period. */
export function FounderGlancePanel({ days }: { days: IntelligencePeriod }) {
  const api = useAppApi()
  const [r, setR] = useState<FounderGlance | 'off' | null | undefined>(undefined)
  const [error, setError] = useState<unknown>(null)
  useEffect(() => {
    if (!api.founderGlance) return setR(null)
    let live = true
    setR((x) => (x === 'off' || x === null ? x : undefined))
    api.founderGlance(days).then(
      (x) => live && (setError(null), setR(x)),
      (e) => live && (setError(e), setR(null)),
    )
    return () => {
      live = false
    }
  }, [api, days])
  if (r === undefined) return <Spinner label="Loading the glance…" />
  if (r === null) return error ? <Message tone="error">{messageFor(error)}</Message> : null
  if (r === 'off') return null
  const p = r.genuine
  return (
    <div className="grid min-w-0 gap-3" data-testid="founder-glance">
      <GlanceHeader p={p} />
      <Overview r={r} p={p} />
      <p className="m-0 text-meta text-ink-600" data-testid="fi-glance-label">
        {r.label} Thresholds are proposals for you to confirm: retention on track from {pct(p.glance.thresholds.retention_on_track ?? null)}, act below{' '}
        {pct(p.glance.thresholds.retention_act ?? null)}; activation on track from {pct(p.glance.thresholds.activation_on_track ?? null)}, act below{' '}
        {pct(p.glance.thresholds.activation_act ?? null)}; sign-ups act when down {pct(p.glance.thresholds.growth_act_drop ?? null)}; issuance watch from{' '}
        {pct(p.glance.thresholds.exposure_watch ?? null)} of the platform ceiling.
      </p>
    </div>
  )
}
