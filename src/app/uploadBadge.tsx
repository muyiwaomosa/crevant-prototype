import { useId } from 'react'
import clsx from 'clsx'

/**
 * The Splitpost logo as the upload indicator (founder decision, Dec 17, 2026, from real-device acceptance).
 *
 * The official badge (public/favicon.svg: ivory ring, cobalt disc, one post in two pieces with an apricot line in the
 * gap). Its ring fills clockwise with the real progress, and the two halves of the post sit apart while it works and
 * close at 100%. Without a measured value it is indeterminate: a short arc turns and the halves breathe (with reduced
 * motion, a still, faint ring). It is a progressbar with the same name, values and data-indeterminate the slim line
 * had, so assistive technology hears exactly what it heard before. It never shows a number of its own.
 *
 * tone: 'light' on a light surface (a cobalt ring), 'dark' over a photo or video (an ivory ring).
 */
export function UploadBadge({
  value,
  label,
  size = 44,
  tone = 'light',
  className,
  testId = 'publishing-progress',
}: {
  value: number | null
  label: string
  size?: number
  tone?: 'light' | 'dark'
  className?: string
  testId?: string
}) {
  const id = useId().replace(/:/g, '')
  const pct = value === null ? null : Math.round(Math.max(0, Math.min(1, value)) * 100)
  const c = 2 * Math.PI * 26
  const gap = pct === null ? 0 : Number((((100 - pct) / 100) * 3).toFixed(2))
  const track = tone === 'dark' ? 'rgb(250 247 241 / 0.3)' : 'var(--color-brand-100)'
  const fill = tone === 'dark' ? '#faf7f1' : 'var(--color-brand-600)'
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={pct === null ? undefined : 0}
      aria-valuemax={pct === null ? undefined : 100}
      aria-valuenow={pct ?? undefined}
      data-testid={testId}
      data-indeterminate={pct === null ? 'true' : 'false'}
      data-badge=""
      className={clsx('inline-grid shrink-0 place-items-center', className)}
      style={{ width: size, height: size }}
    >
      <svg viewBox="0 0 56 56" width={size} height={size} aria-hidden="true" focusable="false">
        <defs>
          <clipPath id={`${id}t`}>
            <polygon points="16,17.5 40,17.5 40,22.45 16,26.5" />
          </clipPath>
          <clipPath id={`${id}b`}>
            <polygon points="16,33.55 40,29.5 40,38.5 16,38.5" />
          </clipPath>
        </defs>
        <circle cx="28" cy="28" r="26" fill="none" stroke={track} strokeWidth="4" />
        {pct === null ? (
          <g className="origin-center motion-safe:animate-badge-spin" style={{ transformBox: 'fill-box' }} data-motion="">
            <circle cx="28" cy="28" r="26" fill="none" stroke={fill} strokeWidth="4" strokeLinecap="round" strokeDasharray={`${(c * 0.22).toFixed(1)} ${c.toFixed(1)}`} className="motion-reduce:opacity-0" />
          </g>
        ) : (
          <circle
            cx="28"
            cy="28"
            r="26"
            fill="none"
            stroke={fill}
            strokeWidth="4"
            strokeLinecap="round"
            strokeDasharray={c.toFixed(1)}
            strokeDashoffset={(c * (1 - pct / 100)).toFixed(1)}
            transform="rotate(-90 28 28)"
            className="motion-safe:transition-[stroke-dashoffset] motion-safe:duration-300 motion-safe:ease-out"
          />
        )}
        <circle cx="28" cy="28" r="24" fill="#2447a6" />
        <rect x="13" y="26.5" width="30" height="3" rx="1.5" fill="#f6b888" transform="rotate(-14 28 28)" />
        <g transform={`translate(0 ${-gap})`}>
          <g className={clsx(pct === null && 'motion-safe:animate-badge-top')}>
            <path clipPath={`url(#${id}t)`} fill="#faf7f1" d="M16 26.5V20.5a3 3 0 0 1 3-3h18a3 3 0 0 1 3 3V26.5Z" />
          </g>
        </g>
        <g transform={`translate(0 ${gap})`}>
          <g className={clsx(pct === null && 'motion-safe:animate-badge-bottom')}>
            <path clipPath={`url(#${id}b)`} fill="#a8d9cf" d="M16 29.5H40V35.5a3 3 0 0 1-3 3H19a3 3 0 0 1-3-3Z" />
          </g>
        </g>
      </svg>
    </div>
  )
}
