/**
 * SP-PRODUCT-005H (20270129600000): the founder intelligence dashboard in Control Center. Founder only; aggregates
 * only (app_founder_intelligence never names a member). Every section says where its figures come from: the live
 * engine in force (the pilot's actual Connection Points, simulated and never redeemable), the live creator side
 * (recorded only while live_points is on) or the shadow simulation (the earlier v3.1 proposal, superseded). Figures are
 * read against the revised economy (SP-PRODUCT-005I, Dec 18, 2026): qualified engagements, points by side against the
 * 50/50 split, and the simulated pool of CA$3 per 1,000 qualified engagements, the only money shown (founder only).
 * What only the revised engine can supply (the multipliers) says it is available when that engine lands. Points may be
 * fractional and keep their fixed precision. Renders nothing on a database without the function; says how to turn it
 * on while founder_intelligence is off. Reading it changes nothing.
 */
import { useEffect, useState, type ReactNode } from 'react'
import { Card } from '../components/ui'
import { Message, Spinner } from '../public/auth/AuthUi'
import { messageFor } from './api'
import { useAppApi } from './AppApiContext'
import {
  INTELLIGENCE_GROUPS,
  INTELLIGENCE_PERIODS,
  offRuleReferrals,
  type Concentration,
  type FounderIntelligence,
  type IntelligenceGroup,
  type IntelligencePeriod,
} from './founderIntelligenceModel'

/** Counts and Connection Points; points keep their fixed precision (1.875 CP is shown as such, never rounded). */
const fmt = (n: number) => n.toLocaleString('en-CA', { maximumFractionDigits: 4 })
const pct = (share: number | null) => (share === null ? '–' : `${Math.round(share * 100)}%`)
const ratio = (a: number, b: number) => (b > 0 ? `${Math.round((a / b) * 100)}%` : '–')
const cad = (cents: number) => (cents / 100).toLocaleString('en-CA', { style: 'currency', currency: 'CAD' })

const PENDING = 'Available when the revised engine lands.'
const PERIOD_LABEL: Record<IntelligencePeriod, string> = { 7: '7 days', 28: '28 days', 90: '90 days', 365: '12 months' }
const GROUP_LABEL: Record<IntelligenceGroup, string> = {
  genuine: 'Genuine pilot members',
  founder: 'Founder',
  test: 'Testers',
  sample: 'Sample and synthetic',
  other: 'Official, admin, restricted or held',
}
const SOURCE_LABEL: Record<string, string> = {
  view: 'Qualified views',
  boost: 'Boost and Boost Plus (removed in the revised economy)',
  creator_share: 'Creator share',
  reaction_share: 'Reaction share',
  referral: 'Referrals',
  feedback_recognition: 'Feedback recognition',
  legacy: 'Earlier legacy actions',
  // The revised engine's components (20270130000000; on their side since 20270130200000).
  supporter: 'Supporter points (revised engine)',
  creator: 'Creator points (revised engine)',
  reaction_author_share: 'Reaction author share (revised engine)',
  reaction_original_share: 'Reaction original share (revised engine)',
}
// Each source's side, as on the server (sim.loyalty_founder_side, 20270130200000: the revised engine's category map,
// with referral points on the supporter side, the adopted founder default). Feedback recognition and legacy are other.
const SUPPORTER_SOURCES = ['view', 'boost', 'supporter', 'referral'] as const
const CREATOR_SOURCES = ['creator_share', 'reaction_share', 'creator', 'reaction_author_share', 'reaction_original_share'] as const
const sumOf = (bySource: Record<string, number>, keys: readonly string[]) => keys.reduce((t, k) => t + (bySource[k] ?? 0), 0)
const SHADOW_KIND_LABEL: Record<string, string> = { view: 'Views', creator: 'Creators', reaction_original: 'Reaction originals', referral: 'Referral bonuses' }
const ATTRIBUTION_LABEL: Record<string, string> = {
  reaction_active: 'Original active (50/50)',
  original_deleted: 'Original deleted (0/100)',
  original_account_deleted: 'Original account deleted (0/100)',
  original_removed_by_moderation: 'Original removed by moderation (half withheld)',
  viewer_is_original_creator: 'Viewer is the original creator (half withheld)',
  original_integrity_confirmed: 'Confirmed finding about the original (half withheld)',
  original_state_unknown: 'Original state unknown (half withheld)',
}
const HOLD_LABEL: Record<string, string> = { view_ring: 'View ring', closed_cluster: 'Closed cluster' }
const ENGINE_LABEL: Record<string, string> = {
  revised: 'the revised Connection Points engine',
  weekly_superseded: 'the superseded weekly engine',
}
const BUCKET_LABEL = { day: 'per day', week: 'per week', month: 'per month' } as const

/** A source badge: what the figures below it are. */
function Source({ kind }: { kind: 'live' | 'shares' | 'shadow' | 'research' }) {
  const text = { live: 'Live engine', shares: 'Live creator side', shadow: 'Shadow simulation (superseded v3.1)', research: 'Simulated pool' }[kind]
  const tone =
    kind === 'live' ? 'bg-brand-50 text-brand-700' : kind === 'research' ? 'bg-spark-100 text-ink-900' : 'bg-sp-secondary-tint text-ink-800'
  return <span className={`inline-flex rounded-full px-2 py-0.5 text-micro font-bold uppercase tracking-[0.04em] ${tone}`}>{text}</span>
}

function Section({ id, title, sources, children }: { id: string; title: string; sources: Array<'live' | 'shares' | 'shadow' | 'research'>; children: ReactNode }) {
  return (
    <section aria-labelledby={`fi-${id}`} className="grid gap-2.5 rounded-[18px] border border-hairline bg-card p-3.5" data-testid={`fi-section-${id}`}>
      <div className="flex flex-wrap items-center gap-2">
        <h3 id={`fi-${id}`} className="font-display text-base font-extrabold leading-snug text-ink-900">
          {title}
        </h3>
        {sources.map((s) => (
          <Source key={s} kind={s} />
        ))}
      </div>
      {children}
    </section>
  )
}

function Tiles({ items }: { items: Array<[string, string, string]> }) {
  return (
    <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
      {items.map(([label, value, id]) => (
        <div key={id} className="rounded-xl bg-paper px-3 py-2">
          <dt className="text-meta text-ink-600">{label}</dt>
          <dd className="font-display text-lg font-extrabold tabular-nums text-ink-900" data-testid={id}>
            {value}
          </dd>
        </div>
      ))}
    </dl>
  )
}

/** Horizontal bars, one hue, each with its count and share as text (no colour needed to read it). */
function Bars({ rows, testId, unit = '' }: { rows: Array<{ label: string; value: number }>; testId: string; unit?: string }) {
  const total = rows.reduce((t, r) => t + r.value, 0)
  const max = Math.max(1, ...rows.map((r) => r.value))
  return (
    <ul className="m-0 grid list-none gap-1.5 p-0" data-testid={testId}>
      {rows.map((r) => (
        <li key={r.label} className="grid gap-0.5" title={`${r.label}: ${fmt(r.value)}${unit} (${ratio(r.value, total)})`}>
          <span className="flex justify-between gap-2 text-meta text-ink-700">
            <span className="min-w-0 wrap-anywhere">{r.label}</span>
            <span className="shrink-0 tabular-nums">
              {fmt(r.value)}
              {unit} · {ratio(r.value, total)}
            </span>
          </span>
          <span className="block h-1.5 overflow-hidden rounded-full bg-ink-100" aria-hidden="true">
            <span className="block h-full rounded-full bg-brand-600" style={{ width: `${(r.value / max) * 100}%` }} />
          </span>
        </li>
      ))}
    </ul>
  )
}

/** Vertical columns over time, one hue, anchored to the baseline; the values are in each column's label and title. */
function Columns({ points, testId, label }: { points: Array<{ key: string; value: number; title: string }>; testId: string; label: string }) {
  const max = Math.max(1, ...points.map((p) => p.value))
  return (
    <div role="img" aria-label={label} className="flex h-24 items-end gap-[2px] border-b border-hairline" data-testid={testId}>
      {points.map((p) => (
        <span key={p.key} title={p.title} aria-label={p.title} className="flex h-full min-w-[3px] flex-1 items-end">
          <span className="block w-full rounded-t-[4px] bg-brand-600" style={{ height: `${p.value > 0 ? Math.max(4, (p.value / max) * 100) : 0}%` }} />
        </span>
      ))}
    </div>
  )
}

function ConcentrationRow({ label, c, testId }: { label: string; c: Concentration; testId: string }) {
  return (
    <li className="flex flex-wrap justify-between gap-x-3 text-meta text-ink-700" data-testid={testId}>
      <span>{label}</span>
      <span className="tabular-nums">
        {c.members > 0 ? `${fmt(c.members)} members · top 1% ${pct(c.top1Share)} · top 10% ${pct(c.top10Share)} · Gini ${c.gini === null ? '–' : c.gini.toFixed(2)}` : 'No points yet'}
      </span>
    </li>
  )
}

export function FounderIntelligencePanel() {
  const api = useAppApi()
  const [days, setDays] = useState<IntelligencePeriod>(28)
  const [r, setR] = useState<FounderIntelligence | 'off' | null | undefined>(undefined)
  const [error, setError] = useState<unknown>(null)
  useEffect(() => {
    if (!api.founderIntelligence) return setR(null)
    let live = true
    setR((x) => (x === 'off' || x === null ? x : undefined))
    api.founderIntelligence(days).then(
      (x) => live && (setError(null), setR(x)),
      (e) => live && (setError(e), setR(null)),
    )
    return () => {
      live = false
    }
  }, [api, days])
  if (r === undefined) return <Spinner label="Loading founder intelligence…" />
  if (r === null) return error ? <Message tone="error">{messageFor(error)}</Message> : null
  return (
    <div data-testid="founder-intelligence-panel">
      <Card className="p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-display text-lg font-extrabold text-ink-900">Founder intelligence</h2>
          {r !== 'off' && (
            <div role="radiogroup" aria-label="Period" className="flex gap-1 rounded-full bg-paper p-1" data-testid="fi-period">
              {INTELLIGENCE_PERIODS.map((p) => (
                <button
                  key={p}
                  type="button"
                  role="radio"
                  aria-checked={p === days}
                  onClick={() => setDays(p)}
                  className={`min-h-8 rounded-full px-3 text-sm font-semibold ${p === days ? 'bg-accent text-on-accent' : 'text-ink-700'}`}
                >
                  {PERIOD_LABEL[p]}
                </button>
              ))}
            </div>
          )}
        </div>
        {r === 'off' ? (
          <p className="mt-3 text-body text-ink-700" data-testid="fi-off">
            Off. Turn on Founder intelligence in Operational switches to see the pilot's aggregates here. Nothing is shown to members.
          </p>
        ) : (
          <Report r={r} />
        )}
      </Card>
    </div>
  )
}

function Report({ r }: { r: FounderIntelligence }) {
  const i = r.issuance
  const al = r.allocations.live
  // Referral points belong on the supporter side (adopted founder default), as on the server; the revised engine's
  // components count on their side (20270130200000).
  const audience = sumOf(al.bySource, SUPPORTER_SOURCES)
  const creator = sumOf(al.bySource, CREATOR_SOURCES)
  const lastWeek = r.connections.weeks[r.connections.weeks.length - 1]
  const offRule = offRuleReferrals(r.referrals)
  const ec = r.economy
  const ex = r.exposure
  return (
    <div className="mt-3 grid gap-3">
      <p className="text-meta text-ink-600" data-testid="fi-label">
        {r.label} Genuine pilot members only unless a figure says otherwise; founder, tester, sample and excluded accounts are counted apart.
      </p>
      <p className="text-meta text-ink-600" data-testid="fi-sources">
        Live points engine: {r.sources.livePointsOn ? 'on' : 'off'}
        {r.sources.livePointsOn ? '' : ', so creator and reaction figures come from the shadow simulation'}. Shadow simulation:{' '}
        {r.sources.shadowEntries > 0
          ? `${fmt(r.sources.shadowEntries)} entries of the superseded v3.1 proposal, configuration ${r.sources.shadowConfig}${r.sources.shadowLastRun ? `, last run ${new Date(r.sources.shadowLastRun).toLocaleDateString('en-CA')}` : ''}`
          : 'not run yet'}
        .{ENGINE_LABEL[r.economy.engine] ? ` Engine selected: ${ENGINE_LABEL[r.economy.engine]}${r.economy.engineInForce ? ' (in force)' : ''}.` : ''}
      </p>

      <Section id="issuance" title="Connection Points issued" sources={['live']}>
        <Tiles
          items={[
            [`Last ${PERIOD_LABEL[r.days as IntelligencePeriod] ?? `${r.days} days`}`, fmt(i.confirmedPeriod), 'fi-issued-period'],
            ['All time', fmt(i.confirmedAllTime), 'fi-issued-all'],
            ['Members earning', fmt(i.membersPeriod), 'fi-issued-members'],
            ['Pending review now', fmt(i.pendingNow), 'fi-issued-pending'],
          ]}
        />
        <Columns
          testId="fi-issuance-chart"
          label={`Confirmed points ${BUCKET_LABEL[i.bucket]}`}
          points={i.series.map((s) => ({ key: s.start, value: s.points, title: `${s.start}: ${fmt(s.points)} CP, ${fmt(s.cumulative)} CP cumulative` }))}
        />
        <p className="text-meta text-ink-600">
          Confirmed points {BUCKET_LABEL[i.bucket]}; cumulative total {fmt(i.series[i.series.length - 1]?.cumulative ?? i.confirmedAllTime)} CP. {fmt(i.reversedPeriod)} CP
          issued this period were declined or reversed.
        </p>
      </Section>

      <Section id="economy" title="Qualified engagements and the 50/50 split" sources={['live']}>
        <Tiles
          items={[
            ['Qualified engagements', fmt(ec.qualifiedEngagementsPeriod), 'fi-qe-period'],
            ['All time', fmt(ec.qualifiedEngagementsAllTime), 'fi-qe-all'],
            ['CP per engagement', ec.pointsPerEngagement === null ? '–' : fmt(ec.pointsPerEngagement), 'fi-cp-per-qe'],
            ['Creator side (target)', `${pct(ec.creatorShare)} (${pct(ec.targetCreatorShare)})`, 'fi-creator-share'],
          ]}
        />
        <Columns
          testId="fi-engagements-chart"
          label={`Qualified engagements ${BUCKET_LABEL[i.bucket]}`}
          points={ec.engagementsSeries.map((s) => ({ key: s.start, value: s.engagements, title: `${s.start}: ${fmt(s.engagements)} qualified engagements` }))}
        />
        <Bars
          testId="fi-sides"
          unit=" CP"
          rows={[
            { label: 'Supporter side', value: ec.pointsBySide.supporter },
            { label: 'Creator side', value: ec.pointsBySide.creator },
            { label: 'Other (feedback recognition, legacy)', value: ec.pointsBySide.other },
          ]}
        />
        <p className="text-meta text-ink-600" data-testid="fi-economy-note">
          Qualified engagements are issued, unreversed qualified views between genuine members. The revised economy pays 1 CP to each participant per
          qualified engagement, split 50/50 between supporters and creators; these figures come from the engine in force, so the creator side stays
          empty while live points are off.
        </p>
        <div className="grid gap-1.5 rounded-xl bg-paper px-3 py-2" data-testid="fi-multipliers">
          <p className="text-meta font-semibold text-ink-800">Relationship multipliers (1×, 1.5×, 2×, 2.5×, 3.75×)</p>
          {ec.multiplierDistribution === null ? (
            <p className="text-meta text-ink-600" data-testid="fi-multipliers-pending">
              Average multiplier and distribution: {PENDING}
            </p>
          ) : ec.averageMultiplier === null ? (
            <p className="text-meta text-ink-600" data-testid="fi-multipliers-none">
              No revised awards behind this period's qualified engagements yet.
            </p>
          ) : (
            <>
              <p className="text-meta text-ink-700" data-testid="fi-average-multiplier">
                Average multiplier {fmt(ec.averageMultiplier)}×
              </p>
              <Bars testId="fi-multiplier-bars" unit=" awards" rows={ec.multiplierDistribution.map((m) => ({ label: `${fmt(m.multiplier)}×`, value: m.count }))} />
            </>
          )}
        </div>
      </Section>

      <Section id="allocations" title="Supporter and creator allocations" sources={['live', 'shadow']}>
        <p className="text-meta text-ink-700" data-testid="fi-split">
          Supporters {fmt(audience)} CP ({ratio(audience, audience + creator)}) to {fmt(al.audienceMembers)} members · creators {fmt(creator)} CP ({ratio(creator, audience + creator)}) to{' '}
          {fmt(al.creatorMembers)} members · {fmt(al.bothMembers)} earned both ways
        </p>
        <Bars testId="fi-sources-bars" unit=" CP" rows={Object.entries(al.bySource).map(([k, v]) => ({ label: SOURCE_LABEL[k] ?? k, value: v }))} />
        <p className="text-meta font-semibold text-ink-800">Shadow simulation (superseded v3.1 proposal), same period</p>
        <Bars testId="fi-shadow-bars" unit=" CP" rows={Object.entries(r.allocations.shadow.byKind).map(([k, v]) => ({ label: SHADOW_KIND_LABEL[k] ?? k, value: v }))} />
      </Section>

      <Section id="reactions" title="Reaction attribution" sources={r.sources.livePointsOn || r.reactions.live.awards > 0 ? ['shares', 'shadow'] : ['shadow']}>
        {r.reactions.live.awards > 0 ? (
          <>
            <p className="text-meta text-ink-700" data-testid="fi-reactions-live">
              {fmt(r.reactions.live.awards)} reaction views: {fmt(r.reactions.live.authorPoints)} CP to reaction authors, {fmt(r.reactions.live.originalPoints)} CP to original
              creators, {fmt(r.reactions.live.withheldPoints)} CP withheld (paid to nobody).
            </p>
            <Bars testId="fi-attribution" rows={Object.entries(r.reactions.live.byAttribution).map(([k, v]) => ({ label: ATTRIBUTION_LABEL[k] ?? k, value: v }))} />
          </>
        ) : (
          <p className="text-meta text-ink-600" data-testid="fi-reactions-live">
            No live reaction shares{r.sources.livePointsOn ? ' in this period' : ': they are recorded only while the live points engine is on'}.
          </p>
        )}
        <p className="text-meta text-ink-700" data-testid="fi-reactions-shadow">
          Shadow: {fmt(r.reactions.shadow.originalPoints)} CP to originals ({fmt(r.reactions.shadow.originalEntries)} entries), {fmt(r.reactions.shadow.authorPoints)} CP to
          reaction authors ({fmt(r.reactions.shadow.authorEntries)} entries).
        </p>
      </Section>

      <Section id="qualification" title="Qualification" sources={['live']}>
        <p className="text-meta text-ink-700" data-testid="fi-qualification">
          {fmt(r.qualification.reached)} of {fmt(r.qualification.members)} genuine members ({ratio(r.qualification.reached, r.qualification.members)}) have reached{' '}
          {fmt(r.qualification.threshold)} CP{r.qualification.provisional ? ' (provisional threshold)' : ''}. Median balance among members with points:{' '}
          {r.qualification.medianBalance === null ? '–' : `${fmt(r.qualification.medianBalance)} CP`}. Shadow: {fmt(r.qualification.shadowQualified)} qualified.
        </p>
        <Bars
          testId="fi-bands"
          rows={r.qualification.bands.map((b) => ({
            label: b.to === null ? `${fmt(b.from)} CP and over` : b.from === b.to ? `${fmt(b.from)} CP` : `${fmt(b.from)} to ${fmt(b.to)} CP`,
            value: b.members,
          }))}
        />
        {r.qualification.candidates.length > 0 && (
          <>
            <p className="text-meta font-semibold text-ink-800">Members past each candidate threshold</p>
            <Bars
              testId="fi-candidates"
              unit=" members"
              rows={r.qualification.candidates.map((c) => ({
                label: `${fmt(c.threshold)} CP${c.threshold === r.qualification.preferredCandidate ? ' (preferred candidate)' : ''}`,
                value: c.reached,
              }))}
            />
          </>
        )}
      </Section>

      <Section id="connections" title="Weekly active connections" sources={['live']}>
        <Tiles
          items={[
            ['Consumers this week', fmt(lastWeek?.consumers ?? 0), 'fi-week-consumers'],
            ['Creators this week', fmt(lastWeek?.creators ?? 0), 'fi-week-creators'],
            ['Connections this week', fmt(lastWeek?.connections ?? 0), 'fi-week-connections'],
            ['Connections in the period', fmt(r.connections.connectionsPeriod), 'fi-period-connections'],
          ]}
        />
        <Columns
          testId="fi-connections-chart"
          label="Viewer and creator connections per week"
          points={r.connections.weeks.map((w) => ({
            key: w.start,
            value: w.connections,
            title: `Week of ${w.start}: ${fmt(w.connections)} connections, ${fmt(w.consumers)} consumers, ${fmt(w.creators)} creators`,
          }))}
        />
      </Section>

      <Section id="retention" title="Retention and relationship multipliers" sources={['live']}>
        <p className="text-meta text-ink-700" data-testid="fi-retention">
          {fmt(r.retention.retained)} of {fmt(r.retention.activePrevious)} members active in the previous period came back ({ratio(r.retention.retained, r.retention.activePrevious)});{' '}
          {fmt(r.retention.activePeriod)} active this period.
        </p>
        {r.retention.multipliers === null ? (
          <p className="text-meta text-ink-600" data-testid="fi-retention-multipliers">
            Relationships by multiplier and active months: {PENDING}
          </p>
        ) : r.retention.multipliers.length === 0 ? (
          <p className="text-meta text-ink-600" data-testid="fi-retention-multipliers">
            Relationships by multiplier: no relationship had a revised award this period.
          </p>
        ) : (
          <Bars testId="fi-retention-multipliers" unit=" relationships" rows={r.retention.multipliers.map((m) => ({ label: `${fmt(m.multiplier)}×`, value: m.count }))} />
        )}
      </Section>

      <Section id="concentration" title="Points concentration" sources={['live', 'shadow']}>
        <ul className="m-0 grid list-none gap-1 p-0">
          <ConcentrationRow label="All points this period" c={r.concentration.all} testId="fi-conc-all" />
          <ConcentrationRow label="Audience points" c={r.concentration.audience} testId="fi-conc-audience" />
          <ConcentrationRow label="Creator points" c={r.concentration.creator} testId="fi-conc-creator" />
          <ConcentrationRow label="Balances, all time" c={r.concentration.balances} testId="fi-conc-balances" />
          <ConcentrationRow label="Shadow audience" c={r.concentration.shadowAudience} testId="fi-conc-shadow-audience" />
          <ConcentrationRow label="Shadow creators" c={r.concentration.shadowCreator} testId="fi-conc-shadow-creator" />
        </ul>
      </Section>

      <Section id="integrity" title="Holds and integrity" sources={['live']}>
        <Tiles
          items={[
            ['Open holds', fmt(r.integrity.openHolds), 'fi-open-holds'],
            ['View ring holds', fmt(r.integrity.openRingHolds), 'fi-ring-holds'],
            ['Overdue for review', fmt(r.integrity.overdueHolds), 'fi-overdue-holds'],
            ['Account holds', fmt(r.integrity.accountHoldsOpen), 'fi-account-holds'],
          ]}
        />
        <p className="text-meta text-ink-700" data-testid="fi-integrity">
          This period, every account: {fmt(r.integrity.awards.issued)} awards issued, {fmt(r.integrity.awards.pendingReview)} held, {fmt(r.integrity.awards.notAwarded)} not awarded.
          Decisions: {fmt(r.integrity.decisions.released)} released, {fmt(r.integrity.decisions.declined)} declined, {fmt(r.integrity.decisions.reversed)} reversed,{' '}
          {fmt(r.integrity.decisions.restored)} restored ({fmt(r.integrity.decisions.byFounder)} by you). Integrity flags:{' '}
          {Object.values(r.integrity.flags).reduce((t, n) => t + n, 0).toLocaleString('en-CA')}; review signals opened {fmt(r.integrity.signalsOpened)}, open{' '}
          {fmt(r.integrity.signalsOpen)}, confirmed {fmt(r.integrity.findingsConfirmed)}.
        </p>
        {Object.keys(r.integrity.holdReasons).length > 0 && (
          <Bars testId="fi-hold-reasons" rows={Object.entries(r.integrity.holdReasons).map(([k, v]) => ({ label: HOLD_LABEL[k] ?? k.replace(/_/g, ' '), value: v }))} />
        )}
        <p className="text-meta text-ink-600" data-testid="fi-holds-by-group">
          Open holds by group: {INTELLIGENCE_GROUPS.map((g) => `${GROUP_LABEL[g]} ${fmt(r.integrity.openHoldsByGroup[g])}`).join(' · ')}. Decide holds in Referrals and rewards.
        </p>
      </Section>

      <Section id="referrals" title="Referrals" sources={['live']}>
        <Tiles
          items={[
            ['Joined', fmt(r.referrals.joined), 'fi-ref-joined'],
            ['Verified', fmt(r.referrals.verified), 'fi-ref-verified'],
            ['Awarded', fmt(r.referrals.awarded), 'fi-ref-awarded'],
            ['Points', fmt(r.referrals.points), 'fi-ref-points'],
          ]}
        />
        <p className="text-meta text-ink-700" data-testid="fi-referrals">
          {fmt(r.referrals.rulePoints)} CP once per person who joins; nothing more for later activity. {fmt(r.referrals.referrers)} members referred;{' '}
          {fmt(r.referrals.pending)} awards pending, {fmt(r.referrals.reversed)} reversed.{' '}
          {offRule > 0 ? `${fmt(offRule)} awards are not ${fmt(r.referrals.rulePoints)} CP: check them.` : `Every award is ${fmt(r.referrals.rulePoints)} CP.`}{' '}
          {fmt(r.referrals.joinedOtherReferrers)} joined through founder, tester or sample accounts (not counted). Shadow simulation referral bonuses:{' '}
          {fmt(r.referrals.shadowReferralPoints)} CP.
        </p>
      </Section>

      <Section id="exposure" title="Simulated reward pool (founder only)" sources={['research']}>
        <Tiles
          items={[
            ['Pool this period', cad(ex.poolPeriodCents), 'fi-pool-period'],
            ['Pool all time', cad(ex.poolAllTimeCents), 'fi-pool-all'],
            ['Value per 1,000 CP', ex.effectiveCentsPer1000CpPeriod === null ? '–' : cad(ex.effectiveCentsPer1000CpPeriod), 'fi-value-per-1000'],
            ['Outstanding', `${fmt(ex.outstandingPoints)} CP`, 'fi-outstanding'],
          ]}
        />
        <p className="text-meta text-ink-700" data-testid="fi-exposure">
          Research benchmark: {cad(ex.poolCentsPer1000Engagements)} per 1,000 qualified engagements, both participants together (not per 1,000 CP).{' '}
          {fmt(ex.qualifiedEngagementsPeriod)} qualified engagements this period fund {cad(ex.poolPeriodCents)} for {fmt(ex.pointsPeriod)} CP issued, so 1,000 CP
          would be worth {ex.effectiveCentsPer1000CpPeriod === null ? '–' : cad(ex.effectiveCentsPer1000CpPeriod)}
          {ex.effectiveCentsPer1000CpAllTime === null ? '' : ` (${cad(ex.effectiveCentsPer1000CpAllTime)} all time)`}. {fmt(ex.overThresholdPoints)} of the{' '}
          {fmt(ex.outstandingPoints)} CP outstanding are held by members over the threshold. Simulated only: nothing is redeemable or paid, and members never
          see a money value.
        </p>
      </Section>

      <Section id="groups" title="Who is counted" sources={['live']}>
        <Bars
          testId="fi-groups"
          unit=" accounts"
          rows={INTELLIGENCE_GROUPS.map((g) => ({ label: `${GROUP_LABEL[g]} · ${fmt(r.groups[g].pointsPeriod)} CP this period`, value: r.groups[g].accounts }))}
        />
      </Section>
    </div>
  )
}
