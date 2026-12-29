import clsx from 'clsx'
import type { ReactNode } from 'react'

/**
 * Shared pieces that keep the sections reading as one story: the eyebrow,
 * the bridge line that hands one section to the next, and the soft wave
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

/** The line that closes a section and leads into the next one. */
export function Bridge({ line, sub, tone = 'light' }: { line: string; sub?: string; tone?: 'light' | 'dark' }) {
  return (
    <div data-testid="bridge" className="mx-auto mt-18 max-w-2xl px-5 text-center sm:mt-20">
      <p className={clsx('font-sp-display text-[clamp(1.35rem,2.6vw,1.9rem)] font-extrabold leading-tight', tone === 'dark' ? 'text-white' : 'text-lp-ink')}>{line}</p>
      {sub && <p className={clsx('mt-2.5 text-base', tone === 'dark' ? 'text-lp-on-navy' : 'text-lp-ink-2')}>{sub}</p>}
    </div>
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
