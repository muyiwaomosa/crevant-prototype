/**
 * SP-PRODUCT-005H: the founder dashboard's small charts and tiles, shared by the founder intelligence report
 * (founderIntelligence.tsx) and its glance (founderGlance.tsx). One hue; every value also as text.
 */
import type { ReactNode } from 'react'

/** Counts and Connection Points; points keep their fixed precision (1.875 CP is shown as such, never rounded). */
export const fmt = (n: number) => n.toLocaleString('en-CA', { maximumFractionDigits: 4 })
export const ratio = (a: number, b: number) => (b > 0 ? `${Math.round((a / b) * 100)}%` : '–')

export function Tiles({ items }: { items: Array<[string, ReactNode, string]> }) {
  return (
    <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
      {items.map(([label, value, id]) => (
        <div key={id} className="min-w-0 rounded-xl bg-paper px-3 py-2">
          <dt className="text-meta text-ink-600">{label}</dt>
          <dd className="font-display text-lg font-extrabold tabular-nums text-ink-900 wrap-anywhere" data-testid={id}>
            {value}
          </dd>
        </div>
      ))}
    </dl>
  )
}

/** Horizontal bars, one hue, each with its count and share as text (no colour needed to read it). */
export function Bars({ rows, testId, unit = '' }: { rows: Array<{ label: string; value: number }>; testId: string; unit?: string }) {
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
export function Columns({ points, testId, label }: { points: Array<{ key: string; value: number; title: string }>; testId: string; label: string }) {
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

