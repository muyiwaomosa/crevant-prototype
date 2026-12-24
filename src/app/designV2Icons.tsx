import { useId } from 'react'

/** Design v6's icons, path for path: a 24px grid, a thin 1.7 stroke. Used only while design_v2 is on. */
const line = {
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.7,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
  'aria-hidden': true,
} as const

type IconProps = { className?: string }

export const V2Icons = {
  home: (p: IconProps) => (
    <svg {...line} {...p}>
      <path d="M4 10.5L12 4l8 6.5V20h-5.5v-5.5h-5V20H4z" />
    </svg>
  ),
  discover: (p: IconProps) => (
    <svg {...line} {...p}>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M15 9l-1.8 4.2L9 15l1.8-4.2z" />
    </svg>
  ),
  split: (p: IconProps) => (
    <svg {...line} {...p}>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 3.5v17M12 12l6 6" />
    </svg>
  ),
  profile: (p: IconProps) => (
    <svg {...line} {...p}>
      <circle cx="12" cy="8.5" r="3.8" />
      <path d="M4.5 20.5c1-4 4.2-6 7.5-6s6.5 2 7.5 6" />
    </svg>
  ),
  chevron: (p: IconProps) => (
    <svg {...line} {...p}>
      <path d="M6 9l6 6 6-6" />
    </svg>
  ),
  heart: ({ filled, ...p }: IconProps & { filled?: boolean }) => (
    <svg {...line} {...p} fill={filled ? 'currentColor' : 'none'}>
      <path d="M12 19.5s-7-4.3-7-9.7A3.9 3.9 0 0112 7.4a3.9 3.9 0 017 2.4c0 5.4-7 9.7-7 9.7z" />
    </svg>
  ),
  comment: (p: IconProps) => (
    <svg {...line} {...p}>
      <path d="M20 11.5a8 7.5 0 01-11.6 6.7L4 19.5l1.3-3.7A7.3 7 0 014 11.5 8 7.5 0 0120 11.5z" />
    </svg>
  ),
  /** React: a new post set on the corner of the one it answers. */
  react: (p: IconProps) => (
    <svg {...line} {...p}>
      <path d="M12 17.5H6.5a3 3 0 01-3-3v-7a3 3 0 013-3h6a3 3 0 013 3v3" />
      <rect x="12" y="10.5" width="8.5" height="9.5" rx="2.5" fill="currentColor" />
    </svg>
  ),
  play: (p: IconProps) => (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" {...p}>
      <path d="M8.5 5.8v12.4a.8.8 0 001.2.7l9.6-6.2a.8.8 0 000-1.4L9.7 5.1a.8.8 0 00-1.2.7z" />
    </svg>
  ),
}

/** The Create button: the one place the two-tone split is used. */
export function SplitCreateMark() {
  const clip = useId()
  return (
    <span
      className="relative grid size-[52px] place-items-center rounded-full shadow-[0_8px_20px_-10px_rgb(36_71_166/0.55)] transition-transform duration-150 ease-out motion-safe:group-active:scale-95"
      data-testid="split-create"
    >
      <svg viewBox="0 0 52 52" aria-hidden="true" className="absolute inset-0 size-full">
        <clipPath id={clip}>
          <circle cx="26" cy="26" r="26" />
        </clipPath>
        <g clipPath={`url(#${clip})`}>
          <rect width="52" height="52" fill="#a8d9cf" />
          <polygon points="-1,-1 53,-1 53,19.52 -1,32.48" fill="#2447a6" />
        </g>
      </svg>
      <span className="relative grid size-[26px] place-items-center rounded-full bg-white text-ink-900">
        <svg {...line} strokeWidth={2.4} className="size-4">
          <path d="M12 5.5v13M5.5 12h13" />
        </svg>
      </span>
    </span>
  )
}

/** The small split dot beside the Connection Points figure. */
export function PointsGlyph() {
  const clip = useId()
  return (
    <svg viewBox="0 0 8 8" aria-hidden="true" className="size-2 shrink-0">
      <clipPath id={clip}>
        <circle cx="4" cy="4" r="4" />
      </clipPath>
      <g clipPath={`url(#${clip})`}>
        <rect width="8" height="8" fill="#a8d9cf" />
        <polygon points="0,0 8,0 8,3 0,5" fill="#2447a6" />
      </g>
    </svg>
  )
}
