import clsx from 'clsx'
import type { ReactNode } from 'react'

/**
 * Shared pieces that keep the sections reading as one story: the eyebrow
 * and the soft wave
 * where one band of colour flows into the next (Dec 29 rebuild: the
 * transitions are gentle, never a hard cut).
 */

export function Eyebrow({ children, tone = 'light', className }: { children: ReactNode; tone?: 'light' | 'dark'; className?: string }) {
  return (
    <p
      className={clsx(
        'inline-block rounded-full px-3.5 py-1.5 text-sm font-bold',
        tone === 'dark' ? 'bg-[#24305a] text-lp-saffron' : 'bg-lp-tint-cobalt text-sp-primary',
        className,
      )}
    >
      {children}
    </p>
  )
}

const WAVES = {
  a: 'M0 40 C 360 90 1080 -10 1440 40 L1440 70 L0 70 Z',
  b: 'M0 30 C 480 -10 960 90 1440 30 L1440 70 L0 70 Z',
  c: 'M0 40 C 360 -10 1080 90 1440 30 L1440 70 L0 70 Z',
  d: 'M0 30 C 480 90 960 -10 1440 40 L1440 70 L0 70 Z',
} as const

/** A soft wave from one band colour (from) into the next (to). Decorative. */
export function Wave({ from, to, shape = 'a' }: { from: string; to: string; shape?: keyof typeof WAVES }) {
  return (
    <svg data-testid="wave" aria-hidden="true" viewBox="0 0 1440 70" preserveAspectRatio="none" className={clsx('block h-12 w-full sm:h-[70px]', from)}>
      <path d={WAVES[shape]} className={to} />
    </svg>
  )
}
