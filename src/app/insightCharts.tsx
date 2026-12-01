import clsx from 'clsx'
import type { ReactNode } from 'react'

/**
 * Small charts for Post Insights and the Insights hub (SP-UX-001 UX-24), in
 * the Cobalt Signature tokens and the existing chart language (GoalRing in
 * progression.tsx, Bars in insights.tsx). Every chart is decorative: the same
 * figures are always written next to it, so screen readers read the text.
 */

/** A ring showing one share (0 to 1), with a label in its centre. */
export function Ring({ share, size = 88, children, testId }: { share: number; size?: number; children?: ReactNode; testId?: string }) {
  const r = 34
  const c = 2 * Math.PI * r
  const s = Math.max(0, Math.min(1, Number.isFinite(share) ? share : 0))
  return (
    <span className="relative inline-grid shrink-0 place-items-center" style={{ width: size, height: size }} data-testid={testId}>
      <svg width={size} height={size} viewBox="0 0 80 80" aria-hidden="true" focusable="false">
        <circle cx="40" cy="40" r={r} fill="none" stroke="var(--color-brand-100)" strokeWidth="9" />
        {s > 0 && (
          <circle
            cx="40"
            cy="40"
            r={r}
            fill="none"
            stroke="var(--color-brand-600)"
            strokeWidth="9"
            strokeLinecap={s >= 1 ? 'butt' : 'round'}
            strokeDasharray={`${(c * s).toFixed(1)} ${c.toFixed(1)}`}
            transform="rotate(-90 40 40)"
          />
        )}
      </svg>
      {children !== undefined && <span className="absolute text-center font-display text-body font-extrabold tabular-nums leading-none text-ink-900">{children}</span>}
    </span>
  )
}

/**
 * Two parts of one whole (Followers and Not following, say) as one bar, with
 * both figures written under it. The first part is cobalt, the second the
 * pale cobalt; the labels carry the meaning.
 */
export function SplitBar({
  left,
  right,
  testId,
}: {
  left: { label: string; value: number }
  right: { label: string; value: number }
  testId?: string
}) {
  const total = left.value + right.value
  const share = total > 0 ? left.value / total : 0
  return (
    <div className="grid gap-1.5" data-testid={testId}>
      <span className="flex h-2.5 overflow-hidden rounded-full bg-brand-100" aria-hidden="true">
        <span className="block h-full rounded-full bg-brand-600" style={{ width: `${(share * 100).toFixed(1)}%` }} />
      </span>
      <dl className="flex items-baseline justify-between gap-3 text-meta">
        <div className="flex min-w-0 flex-row-reverse items-baseline gap-1.5">
          <dt className="truncate text-ink-600">
            <span className="mr-1 inline-block size-2 rounded-full bg-brand-600 align-middle" aria-hidden="true" />
            {left.label}
          </dt>
          <dd className="font-display font-extrabold tabular-nums text-ink-900">{left.value.toLocaleString('en-US')}</dd>
        </div>
        <div className="flex min-w-0 flex-row-reverse items-baseline gap-1.5">
          <dt className="truncate text-ink-600">
            <span className="mr-1 inline-block size-2 rounded-full bg-brand-200 align-middle" aria-hidden="true" />
            {right.label}
          </dt>
          <dd className="font-display font-extrabold tabular-nums text-ink-900">{right.value.toLocaleString('en-US')}</dd>
        </div>
      </dl>
    </div>
  )
}

/**
 * Horizontal bars, one per row, scaled to the largest. A row whose value is
 * null isn't measured: it says so in words and draws no bar (never a 0).
 */
export function MeterRows({ rows, testId }: { rows: Array<{ key: string; label: string; value: number | null; missing?: string }>; testId?: string }) {
  const max = Math.max(1, ...rows.map((r) => r.value ?? 0))
  return (
    <dl className="grid gap-2" data-testid={testId}>
      {rows.map((r) => (
        <div key={r.key} className="grid grid-cols-[minmax(6.5rem,8.5rem)_1fr_auto] items-center gap-2.5 text-body" data-testid={`meter-${r.key}`}>
          <dt className="text-ink-800">{r.label}</dt>
          {r.value === null ? (
            <dd className="col-span-2 text-meta text-sp-muted" data-testid="not-measured">
              {r.missing ?? 'Not measured yet'}
            </dd>
          ) : (
            <>
              <span className="h-2.5 rounded-full bg-ink-100" aria-hidden="true">
                <span className={clsx('block h-2.5 rounded-full bg-brand-600', r.value === 0 && 'hidden')} style={{ width: `${(100 * r.value) / max}%` }} />
              </span>
              <dd className="min-w-8 text-right font-display font-extrabold tabular-nums text-ink-900">{r.value.toLocaleString('en-US')}</dd>
            </>
          )}
        </div>
      ))}
    </dl>
  )
}

/** Column bars across a timeline (the share of watches still playing at each 5% of a video). */
export function TimelineBars({ values, testId }: { values: number[]; testId?: string }) {
  return (
    <div className="grid gap-1" data-testid={testId}>
      <div className="flex h-20 items-end gap-[3px]" aria-hidden="true">
        {values.map((v, i) => (
          <span key={i} className="block flex-1 rounded-t-[3px] bg-brand-600" style={{ height: `${Math.max(2, Math.round(Math.max(0, Math.min(1, v)) * 100))}%` }} />
        ))}
      </div>
      <div className="flex justify-between text-caption text-sp-muted" aria-hidden="true">
        <span>Start</span>
        <span>End</span>
      </div>
    </div>
  )
}
