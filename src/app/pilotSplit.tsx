import { useEffect, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Award, Check, ChevronRight, FlaskConical, X } from 'lucide-react'
import { Card, EmptyState, PageHeader } from '../components/ui'
import { Message, Spinner } from '../public/auth/AuthUi'
import { messageFor, type PilotCheck, type PilotSplit } from './api'
import { useAppApi } from './AppApiContext'
import { MemberLink } from './components'
import { useFeaturesState } from './onboarding'

/**
 * SP-PRODUCT-003 v3.1 Package F: the pilot view of My Split. While pilot_split is on (and the server has Package F),
 * My Split links to a Pilot page that shows what the proposed pilot economy (Package B's shadow engine) holds for the
 * member, in points only: lifetime, available, pending and simulated redeemed points, progress toward the minimum
 * redemption, the qualification checklist, relationship levels, points per post and achievement milestones.
 *
 * There is no money value anywhere on it (the research valuation stays in the founder's report), nothing can be
 * redeemed from it, and the milestones are recognition only: worked out from lifetime points, never recorded, never
 * worth a point.
 */

/** The pilot view is on and the server has it. */
export function usePilotSplitOn(): boolean {
  const f = useFeaturesState()
  return f?.pilotSplit === true && f?.pilotSplitAvailable === true
}

const pts = new Intl.NumberFormat('en-CA', { maximumFractionDigits: 1 })
/** Points as the pilot counts them (tenths are possible: a creator's share of a reaction is half a read). */
export const cp = (n: number) => `${pts.format(n)} CP`

const CHECK_TEXT: Record<PilotCheck, (q: PilotSplit['qualification']) => string> = {
  points: (q) => `${pts.format(q.minPoints)} CP available`,
  account_age: (q) => `Account at least ${q.accountAgeDays} days old`,
  active_days: (q) => `Active on ${q.requiredActiveDays} days in the last ${q.windowDays} (you: ${q.activeDays})`,
  verified: () => 'Email address verified',
  policies: () => 'Current policies accepted',
  good_standing: () => 'Account in good standing',
}

/** The link from My Split to the Pilot page (only while the switch is on). */
export function PilotSplitEntry() {
  const on = usePilotSplitOn()
  if (!on) return null
  return (
    <Link
      to="/app/split/pilot"
      className="flex items-center gap-3 rounded-card border border-card-edge bg-card p-3.5 text-left transition-colors hover:bg-ink-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-500"
      data-testid="split-pilot-entry"
    >
      <span className="grid size-11 shrink-0 place-items-center rounded-[14px] bg-brand-50 text-brand-700" aria-hidden="true">
        <FlaskConical className="size-[22px]" />
      </span>
      <span className="grid min-w-0 flex-1 gap-0.5">
        <span className="text-body font-semibold text-ink-900">Pilot preview</span>
        <span className="text-meta text-muted">Your levels, milestones and progress in the proposed pilot, in points</span>
      </span>
      <ChevronRight className="size-[18px] shrink-0 text-ink-400" aria-hidden="true" />
    </Link>
  )
}

function usePilotSplit() {
  const api = useAppApi()
  const [state, setState] = useState<{ data?: PilotSplit | null; error?: string }>({})
  useEffect(() => {
    let live = true
    if (!api.myPilotSplit) {
      setState({ data: null })
      return
    }
    api.myPilotSplit().then(
      (data) => live && setState({ data }),
      (e: unknown) => live && setState({ error: messageFor(e) }),
    )
    return () => {
      live = false
    }
  }, [api])
  return state
}

/** The Pilot page (/app/split/pilot). Anything else (the switch off, an older server) shows the fallback. */
export function PilotSplitPage({ fallback }: { fallback: ReactNode }) {
  const on = usePilotSplitOn()
  const known = useFeaturesState() !== undefined
  if (!known) return <Spinner label="Loading…" />
  if (!on) return <>{fallback}</>
  return <PilotSplitView />
}

function PilotSplitView() {
  const { data, error } = usePilotSplit()
  return (
    <>
      <PageHeader title="Pilot preview" subtitle="What the proposed pilot would hold for you, in points." />
      <p className="mb-4 rounded-card bg-ink-50 px-3.5 py-3 text-meta text-ink-700" data-testid="pilot-disclosure">
        This is a simulation of a proposed pilot. It counts points only: nothing here is paid, redeemable or guaranteed,
        and your current points and rewards are unchanged.
      </p>
      {error ? (
        <Message tone="error">{error}</Message>
      ) : data === undefined ? (
        <Spinner label="Loading…" />
      ) : data === null ? (
        <EmptyState icon={<FlaskConical className="size-6" aria-hidden="true" />} title="Not available yet" body="The pilot preview isn't available right now." />
      ) : (
        <PilotBody data={data} />
      )}
    </>
  )
}

function PilotBody({ data }: { data: PilotSplit }) {
  const { points, progress, qualification } = data
  const pct = progress.target > 0 ? Math.min(100, Math.round((progress.available / progress.target) * 100)) : 0
  return (
    <div className="grid gap-4" data-testid="pilot-split">
      <Card className="grid gap-3 p-4">
        <h2 className="text-body font-bold text-ink-900">Your points</h2>
        <dl className="grid grid-cols-2 gap-3" data-testid="pilot-points">
          <Stat label="Lifetime" value={cp(points.lifetime)} testId="pilot-lifetime" />
          <Stat label="Available" value={cp(points.available)} testId="pilot-available" />
          <Stat label="Pending review" value={cp(points.pending)} testId="pilot-pending" />
          <Stat label="Simulated redeemed" value={cp(points.simulatedRedeemed)} testId="pilot-redeemed" />
        </dl>
      </Card>

      <Card className="grid gap-2 p-4">
        <h2 className="text-body font-bold text-ink-900">Progress toward {cp(progress.target)}</h2>
        <div
          role="progressbar"
          aria-label={`Progress toward ${cp(progress.target)}`}
          aria-valuemin={0}
          aria-valuemax={progress.target}
          aria-valuenow={Math.min(progress.available, progress.target)}
          className="h-2.5 overflow-hidden rounded-full bg-ink-100"
          data-testid="pilot-progress"
        >
          <div className="h-full rounded-full bg-brand-500" style={{ width: `${pct}%` }} />
        </div>
        <p className="text-meta text-ink-700" data-testid="pilot-remaining">
          {progress.remaining > 0 ? `${cp(progress.remaining)} to go` : `You've reached ${cp(progress.target)}`}
        </p>
      </Card>

      <Card className="grid gap-2 p-4">
        <h2 className="text-body font-bold text-ink-900">Qualification checklist</h2>
        <ul className="grid gap-1.5" data-testid="pilot-checklist">
          {qualification.checks.map((c) => (
            <li key={c.key} className="flex items-start gap-2 text-meta" data-testid={`pilot-check-${c.key}`} data-met={c.met}>
              {c.met ? (
                <Check className="mt-0.5 size-4 shrink-0 text-brand-600" aria-hidden="true" />
              ) : (
                <X className="mt-0.5 size-4 shrink-0 text-ink-400" aria-hidden="true" />
              )}
              <span className={c.met ? 'text-ink-900' : 'text-ink-600'}>
                {CHECK_TEXT[c.key](qualification)}
                <span className="sr-only">{c.met ? ' (met)' : ' (not yet)'}</span>
              </span>
            </li>
          ))}
        </ul>
        <p className="text-meta text-muted" data-testid="pilot-qualification-state">
          {qualification.qualified
            ? 'You have qualified in the pilot simulation.'
            : qualification.eligible
              ? 'You meet every check in the pilot simulation.'
              : 'Every check must be met to qualify in the pilot simulation.'}
        </p>
      </Card>

      <Card className="grid gap-2 p-4">
        <h2 className="text-body font-bold text-ink-900">Milestones</h2>
        <p className="text-meta text-muted">Recognition for your lifetime points. Milestones are not worth points.</p>
        <ol className="grid gap-1.5" data-testid="pilot-milestones">
          {data.milestones.map((m) => (
            <li key={m.points} className="flex items-center gap-2 text-meta" data-reached={m.reached} data-testid={`pilot-milestone-${m.points}`}>
              <Award className={`size-4 shrink-0 ${m.reached ? 'text-spark-600' : 'text-ink-300'}`} aria-hidden="true" />
              <span className={m.reached ? 'font-semibold text-ink-900' : 'text-ink-600'}>{m.name}</span>
              <span className="ml-auto tabular-nums text-muted">{pts.format(m.points)}</span>
              <span className="sr-only">{m.reached ? '(reached)' : '(not yet)'}</span>
            </li>
          ))}
        </ol>
      </Card>

      <Card className="grid gap-2 p-4">
        <h2 className="text-body font-bold text-ink-900">Your relationships</h2>
        <p className="text-meta text-muted">
          Reading a creator in more weeks raises your level with them, and each qualified read earns more:{' '}
          {data.levels.map((l) => `${l.name} ${cp(l.points)}`).join(', ')}.
        </p>
        {data.relationships.length === 0 ? (
          <p className="text-meta text-ink-600" data-testid="pilot-relationships-empty">
            None yet. Your levels appear here once you read creators in the pilot.
          </p>
        ) : (
          <ul className="grid gap-2" data-testid="pilot-relationships">
            {data.relationships.map((r) => (
              <li key={r.creator.id} className="grid gap-0.5 rounded-card bg-ink-50 px-3 py-2" data-testid="pilot-relationship">
                <span className="flex items-center gap-2 text-meta">
                  <MemberLink member={r.creator} className="font-semibold text-ink-900" />
                  <span className="ml-auto font-semibold text-ink-900">{r.levelName}</span>
                </span>
                <span className="text-meta text-ink-600">
                  {cp(r.pointsPerRead)} a read · {r.weeks} {r.weeks === 1 ? 'week' : 'weeks'}
                  {r.nextLevelName && r.weeksToNext !== null && r.nextPointsPerRead !== null
                    ? ` · ${r.weeksToNext} more ${r.weeksToNext === 1 ? 'week' : 'weeks'} to ${r.nextLevelName} (${cp(r.nextPointsPerRead)})`
                    : ' · the top level'}
                </span>
              </li>
            ))}
          </ul>
        )}
        {data.readersByLevel.length > 0 ? (
          <p className="text-meta text-ink-700" data-testid="pilot-readers">
            Your readers: {data.readersByLevel.map((r) => `${pts.format(r.readers)} ${r.name}`).join(', ')}.
          </p>
        ) : null}
      </Card>

      <Card className="grid gap-2 p-4">
        <h2 className="text-body font-bold text-ink-900">Points per post</h2>
        {data.posts.length === 0 ? (
          <p className="text-meta text-ink-600" data-testid="pilot-posts-empty">
            None yet. Points your posts earn in the pilot appear here.
          </p>
        ) : (
          <ul className="grid gap-2" data-testid="pilot-posts">
            {data.posts.map((p) => (
              <li key={p.postId} data-testid="pilot-post">
                <Link
                  to={`/app/post/${encodeURIComponent(p.postId)}`}
                  className="grid gap-0.5 rounded-card bg-ink-50 px-3 py-2 hover:bg-ink-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-500"
                >
                  <span className="line-clamp-2 text-meta text-ink-900">{p.excerpt || 'Your post'}</span>
                  <span className="text-meta text-ink-600">
                    <span className="font-semibold text-ink-900">{cp(p.points)}</span> · {pts.format(p.reads)} {p.reads === 1 ? 'read' : 'reads'}
                    {p.reactionPoints > 0 ? ` · ${cp(p.reactionPoints)} from reactions` : ''}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  )
}

function Stat({ label, value, testId }: { label: string; value: string; testId: string }) {
  return (
    <div className="grid gap-0.5 rounded-card bg-ink-50 px-3 py-2">
      <dt className="text-meta text-muted">{label}</dt>
      <dd className="text-body font-bold tabular-nums text-ink-900" data-testid={testId}>
        {value}
      </dd>
    </div>
  )
}
