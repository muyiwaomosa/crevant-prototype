import { useEffect, useId, useRef, useState } from 'react'
import clsx from 'clsx'
import { ChevronRight } from 'lucide-react'
import type { MyConnection, PointsBySource, PointsSourceSide } from './api'
import { useBackgroundRefresh } from './connection'
import { fmtMultiplier, fmtPoints } from './revisedEngine'
import { sideLabels } from './splitJourneyModel'
import { JOURNEY_FRAMING, JOURNEY_FRAMING_TITLE, JOURNEY_RETURN_LINE, SOURCES_COPY, groupSources, multiplierSummary, type SourceGroup } from './splitSourcesModel'

/**
 * SP-PRODUCT-005 (founder, Dec 19): My Split's points by source, minimal at first with the detail one tap away; the
 * Discover, Connect, Deepen framing; and the automatic refresh while My Split is open. Engine aware like the other
 * cards: the 50/50 wording only with live_points on, multipliers only while the revised engine is in force, and the
 * creator return award only when the server reports it (splitSourcesModel.ts). Points only, simulated, no cash value.
 */

const SIDE_TONE: Record<PointsSourceSide, string> = { audience: 'bg-brand-600', creator: 'bg-sp-secondary-text', other: 'bg-ink-300' }

export function PointsBySourceSection({
  data,
  pending,
  livePoints,
  inForce,
  relationships = null,
  reactionSplit,
}: {
  data: PointsBySource
  /** Points still being checked (the balance's pending part); app_my_points_by_source reports confirmed points only. */
  pending: number
  livePoints: boolean
  inForce: boolean
  /** The member's Clique relationships (app_my_connections), summarised while the revised engine is in force. */
  relationships?: MyConnection[] | null
  /** Whether the reaction split may be named (default: with live_points on); the sample preview leaves it out. */
  reactionSplit?: boolean
}) {
  const titleId = useId()
  const o = { livePoints, inForce }
  const labels = sideLabels(o)
  const sides = (['audience', 'creator', 'other'] as const).filter((s) => data[s] > 0)
  const groups = groupSources(data, { ...o, reactionSplit })
  const multipliers = inForce && relationships ? multiplierSummary(relationships, fmtMultiplier) : null
  return (
    <section aria-labelledby={titleId} className="grid gap-2.5 rounded-[18px] border border-hairline bg-card p-3.5" data-testid="split-journey-sources">
      <div className="grid gap-0.5">
        <h2 id={titleId} className="font-display text-base font-extrabold leading-snug tracking-[-0.01em] text-ink-900">
          {SOURCES_COPY.title}
        </h2>
        <p className="m-0 flex flex-wrap gap-x-3 gap-y-0.5 text-meta" data-testid="split-sources-status">
          <span className="font-semibold tabular-nums text-ink-900" data-testid="split-sources-confirmed" data-value={data.total}>
            {SOURCES_COPY.confirmed(fmtPoints(data.total))}
          </span>
          {pending > 0 && (
            <span className="tabular-nums text-ink-600" data-testid="split-sources-pending" data-value={pending}>
              {SOURCES_COPY.pending(fmtPoints(pending))}
            </span>
          )}
        </p>
      </div>
      {sides.length > 0 && (
        <div className="flex h-2.5 overflow-hidden rounded-full bg-ink-100" aria-hidden="true">
          {sides.map((s) => (
            <span key={s} className={SIDE_TONE[s]} style={{ width: `${(data[s] / data.total) * 100}%` }} />
          ))}
        </div>
      )}
      <dl className="m-0 flex flex-wrap gap-x-4 gap-y-1 text-meta" data-testid="split-sources-sides">
        {sides.map((s) => (
          <div key={s} className="flex items-center gap-1.5" data-side={s}>
            <span aria-hidden="true" className={clsx('size-2.5 rounded-full', SIDE_TONE[s])} />
            <dt className="text-ink-600">{labels[s]}</dt>
            <dd className="m-0 font-semibold tabular-nums text-ink-900">{fmtPoints(data[s])} CP</dd>
          </div>
        ))}
      </dl>
      <details className="group -mx-1 rounded-[14px]" data-testid="split-sources-more">
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-[12px] px-1 text-meta font-semibold text-brand-700 hover:bg-ink-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-500">
          <span>{SOURCES_COPY.more}</span>
          <ChevronRight className="size-4 shrink-0 transition-transform group-open:rotate-90 motion-reduce:transition-none" aria-hidden="true" />
        </summary>
        <div className="grid gap-3 px-1 pb-1 pt-1.5">
          <div className="grid gap-2.5" data-testid="split-sources-breakdown">
            {groups.map((g) => (
              <GroupRow key={g.key} g={g} />
            ))}
          </div>
          {multipliers && (
            <div className="grid gap-0.5 rounded-[12px] bg-sp-secondary-tint px-3 py-2" data-testid="split-sources-multipliers">
              <p className="m-0 text-meta font-semibold text-ink-900">{SOURCES_COPY.multipliersTitle}</p>
              <p className="m-0 text-meta text-ink-700">{multipliers}</p>
              <a href="#connections" className="inline-flex min-h-11 items-center gap-0.5 justify-self-start text-meta font-semibold text-brand-700 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-500" data-testid="split-sources-multipliers-link">
                {SOURCES_COPY.multipliersLink}
                <ChevronRight className="size-4" aria-hidden="true" />
              </a>
            </div>
          )}
          <dl className="m-0 grid gap-1 border-t border-hairline pt-2.5 text-meta" data-testid="split-sources-states">
            <div className="flex items-center justify-between gap-3" data-state="confirmed">
              <dt className="text-ink-700">Confirmed</dt>
              <dd className="m-0 font-semibold tabular-nums text-ink-900">{fmtPoints(data.total)} CP</dd>
            </div>
            <div className="flex items-center justify-between gap-3" data-state="pending">
              <dt className="text-ink-700">Being checked</dt>
              <dd className="m-0 font-semibold tabular-nums text-ink-900">{fmtPoints(Math.max(0, pending))} CP</dd>
            </div>
          </dl>
          <p className="m-0 text-caption text-ink-600" data-testid="split-sources-note">
            {SOURCES_COPY.pendingNote} {SOURCES_COPY.simulated}
          </p>
        </div>
      </details>
    </section>
  )
}

function GroupRow({ g }: { g: SourceGroup }) {
  const split = g.items.length > 1
  return (
    <div className="grid gap-0.5" data-testid="split-sources-group" data-group={g.key}>
      <div className="flex items-baseline justify-between gap-3 text-meta">
        <span className="min-w-0 font-semibold text-ink-900">{g.label}</span>
        <span className="shrink-0 font-semibold tabular-nums text-ink-900">{fmtPoints(g.points)} CP</span>
      </div>
      <p className="m-0 text-caption text-ink-600">{g.detail}</p>
      {split && (
        <dl className="m-0 grid gap-0.5 pl-3 text-caption">
          {g.items.map((x) => (
            <div key={x.key} className="flex items-baseline justify-between gap-3" data-source={x.key}>
              <dt className="min-w-0 text-ink-700">{x.label}</dt>
              <dd className="m-0 shrink-0 tabular-nums text-ink-900">{fmtPoints(x.points)}</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  )
}

/**
 * Discover, Connect, Deepen: three short steps. The return line only while the server reports the creator return award
 * and the revised engine is in force with live points; otherwise Connect promises no points to anyone.
 */
export function JourneyFraming({ returnLine = false, compact = false }: { returnLine?: boolean; compact?: boolean }) {
  const titleId = useId()
  const list = (
    <ol className="m-0 grid list-none gap-2 p-0 text-meta" aria-label={compact ? JOURNEY_FRAMING_TITLE : undefined} data-testid="journey-framing-steps">
      {JOURNEY_FRAMING.map((s, i) => (
        <li key={s.key} className="flex min-w-0 items-start gap-2.5" data-step={s.key}>
          <span className="grid size-6 shrink-0 place-items-center rounded-full bg-brand-600 text-caption font-bold text-paper" aria-hidden="true">
            {i + 1}
          </span>
          <span className="grid min-w-0 gap-0.5">
            <b className="font-semibold text-ink-900">{s.title}</b>
            <span className="text-ink-700">{s.body}</span>
            {s.key === 'connect' && returnLine && (
              <span className="text-ink-700" data-testid="journey-framing-return">
                {JOURNEY_RETURN_LINE}
              </span>
            )}
          </span>
        </li>
      ))}
    </ol>
  )
  if (compact)
    return (
      <div className="rounded-[14px] bg-ink-50 px-3 py-2.5" data-testid="journey-framing">
        {list}
      </div>
    )
  return (
    <section aria-labelledby={titleId} className="grid gap-2.5 rounded-[18px] border border-hairline bg-card p-3.5" data-testid="journey-framing">
      <h2 id={titleId} className="font-display text-base font-extrabold leading-snug tracking-[-0.01em] text-ink-900">
        {JOURNEY_FRAMING_TITLE}
      </h2>
      {list}
    </section>
  )
}

/**
 * My Split's automatic refresh: a key that moves when the member comes back to the tab or the window (at most every 20
 * seconds) and every 60 seconds while the page is visible (nothing while hidden). The reads that depend on it read
 * again without leaving My Split; the shared balance refreshes itself on the same schedule (ConnectionProvider).
 */
export function useSplitRefreshKey(): number {
  const [key, setKey] = useState(0)
  const bump = useRef(() => setKey((k) => k + 1)).current
  useBackgroundRefresh(bump)
  return key
}

/**
 * A polite announcement when the points change while My Split is open (never on the first read, never moving focus).
 * Cleared after a few seconds so it is said once.
 */
export function SplitPointsAnnouncer({ balance, confirmed, pending }: { balance: number | null; confirmed: number | null; pending: number }) {
  const [text, setText] = useState('')
  const seen = useRef<string | null>(null)
  const sig = balance === null ? null : `${balance}|${confirmed ?? ''}|${pending}`
  useEffect(() => {
    if (sig === null) return
    if (seen.current === null) {
      seen.current = sig
      return
    }
    if (seen.current === sig) return
    seen.current = sig
    setText(SOURCES_COPY.updated(fmtPoints(balance ?? 0)))
    const t = window.setTimeout(() => setText(''), 7000)
    return () => window.clearTimeout(t)
  }, [sig, balance])
  return (
    <div role="status" aria-live="polite" aria-atomic="true" className="sr-only" data-testid="split-points-live">
      {text}
    </div>
  )
}
