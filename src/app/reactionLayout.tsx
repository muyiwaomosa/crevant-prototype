import clsx from 'clsx'
import { useEffect, useState, type ReactNode } from 'react'
import { ArrowLeftRight, PictureInPicture2, Rows2 } from 'lucide-react'

/**
 * Splitpost v8.3 (founder report, Dec 26: "the reactor blocks most of the screen"): how a reaction's two pictures are
 * laid out. "stacked" (the default) shows the original and the reaction side by side or one above the other, each in
 * its own frame, so neither ever covers the other; "pip" is the picture-in-picture view, with a small window in a
 * corner. The member's last choice is remembered on this device only (localStorage), never sent anywhere, and every
 * reaction on screen follows it.
 */
export type ReactionLayoutMode = 'stacked' | 'pip'
export const REACTION_LAYOUT_KEY = 'splitpost.reaction_layout'
const CHANGED = 'splitpost:reaction-layout'

export function reactionLayoutMode(): ReactionLayoutMode {
  try {
    return typeof window !== 'undefined' && window.localStorage.getItem(REACTION_LAYOUT_KEY) === 'pip' ? 'pip' : 'stacked'
  } catch {
    return 'stacked'
  }
}

export function setReactionLayoutMode(mode: ReactionLayoutMode): void {
  try {
    if (mode === 'stacked') window.localStorage.removeItem(REACTION_LAYOUT_KEY)
    else window.localStorage.setItem(REACTION_LAYOUT_KEY, mode)
  } catch {
    // Storage refused (private mode): the choice holds for this page only.
  }
  try {
    window.dispatchEvent(new Event(CHANGED))
  } catch {
    // No window (tests without a DOM).
  }
}

/** The remembered layout, kept in step with every other reaction on screen and other tabs. */
export function useReactionLayoutMode(): [ReactionLayoutMode, (mode: ReactionLayoutMode) => void] {
  const [mode, setMode] = useState<ReactionLayoutMode>(() => reactionLayoutMode())
  useEffect(() => {
    const sync = () => setMode(reactionLayoutMode())
    window.addEventListener(CHANGED, sync)
    window.addEventListener('storage', sync)
    return () => {
      window.removeEventListener(CHANGED, sync)
      window.removeEventListener('storage', sync)
    }
  }, [])
  return [
    mode,
    (m: ReactionLayoutMode) => {
      setMode(m)
      setReactionLayoutMode(m)
    },
  ]
}

/**
 * The row under a reaction's pictures: Stacked | Picture in picture (a pair of toggle buttons), and Swap. Every target
 * is 44px; the pressed choice is said (aria-pressed) and shown in the accent colour.
 */
export function ReactionLayoutBar({
  mode,
  onMode,
  onSwap,
  swapLabel,
  pipAvailable = true,
  start,
  className,
}: {
  mode: ReactionLayoutMode
  onMode: (m: ReactionLayoutMode) => void
  onSwap: () => void
  swapLabel: string
  /** False where a window would cover words (a written original): only Stacked, and Swap. */
  pipAvailable?: boolean
  /** Something at the start of the row (the 50/50 chip on the reaction page). */
  start?: ReactNode
  className?: string
}) {
  const btn = 'inline-flex min-h-11 items-center gap-1.5 rounded-full px-3 text-meta font-semibold focus-visible:outline-[2.5px] focus-visible:outline-offset-2 focus-visible:outline-accent-edge'
  const off = 'bg-surface-card text-text-primary ring-1 ring-border hover:bg-surface-inset'
  const on = 'bg-accent-fill text-on-accent'
  return (
    <div className={clsx('flex flex-wrap items-center gap-2', className)} data-testid="reaction-layout-bar" data-mode={mode}>
      {start}
      <div className="ml-auto flex items-center gap-1.5" role="group" aria-label="Reaction layout">
        <button type="button" onClick={() => onMode('stacked')} aria-pressed={mode === 'stacked'} className={clsx(btn, mode === 'stacked' ? on : off)} data-testid="reaction-layout-stacked">
          <Rows2 className="size-4" aria-hidden="true" />
          Stacked
        </button>
        {pipAvailable && (
          <button type="button" onClick={() => onMode('pip')} aria-pressed={mode === 'pip'} aria-label="Picture in picture" title="Picture in picture" className={clsx(btn, mode === 'pip' ? on : off)} data-testid="reaction-layout-pip">
            <PictureInPicture2 className="size-4" aria-hidden="true" />
            PiP
          </button>
        )}
        <button type="button" onClick={onSwap} aria-label={swapLabel} title={swapLabel} className={clsx(btn, off, 'w-11 justify-center px-0')} data-testid="reaction-swap-button">
          <ArrowLeftRight className="size-4" aria-hidden="true" />
        </button>
      </div>
    </div>
  )
}
