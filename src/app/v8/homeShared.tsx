import { createContext, useContext, useRef, type ReactNode } from 'react'
import { usePhotoLinks } from '../media'
import { resolvesDark, useDeviceDark, useThemeChoice } from '../theme'
import type { V8Skin } from '../v8Colour'

/**
 * v8 redesign, Home (design_v3; the founder-approved v8 prototype, Dec 25, 2026): what Home's v8 pieces share.
 *
 * - useV8Skin: Light (the default) or Dark, from the app's own theme setting (theme.ts), the same reading that sets
 *   data-theme="dark" on the root (designV2.ts).
 * - HomeCardsProvider / useHomeCards: only on Home, so a post card becomes a colour block there and nowhere else. It
 *   also hands each card its place in the feed (the light palette rotates by position) and the hue of the card above
 *   it (the dark skin never puts two cards of a similar colour together).
 * - compactCount, clock: how counts and durations read on the v8 badges.
 *
 * Only while design_v3 is on: with it off nothing here is used.
 */

export function useV8Skin(): V8Skin {
  return resolvesDark(useThemeChoice(), useDeviceDark()) ? 'dark' : 'light'
}

type Registry = {
  /** The card's place in the feed: the first time an id is seen it takes the next number (render order is feed order). */
  indexOf(id: string): number
  /** The chosen hue of the card at a place (dark skin), for the card below it. */
  hues: Map<number, number>
}

const HomeCards = createContext<Registry | null>(null)

export function HomeCardsProvider({ children, on }: { children: ReactNode; on: boolean }) {
  const reg = useRef<Registry | null>(null)
  if (!reg.current) {
    const ids = new Map<string, number>()
    reg.current = {
      indexOf(id) {
        let i = ids.get(id)
        if (i === undefined) {
          i = ids.size
          ids.set(id, i)
        }
        return i
      },
      hues: new Map(),
    }
  }
  return <HomeCards.Provider value={on ? reg.current : null}>{children}</HomeCards.Provider>
}

/** Set on Home's feed while design_v3 is on: the card's place and its neighbour's hue. Null everywhere else. */
export function useHomeCards(): Registry | null {
  return useContext(HomeCards)
}

/** "860", "2.1k", "27k", "1.2M": the v8 badges' short counts. */
export function compactCount(n: number): string {
  const v = Math.max(0, Math.round(Number.isFinite(n) ? n : 0))
  if (v < 1000) return String(v)
  if (v < 10_000) return `${(Math.floor(v / 100) / 10).toFixed(1).replace(/\.0$/, '')}k`
  if (v < 1_000_000) return `${Math.floor(v / 1000)}k`
  return `${(Math.floor(v / 100_000) / 10).toFixed(1).replace(/\.0$/, '')}M`
}

/** "0:06", "1:24": a duration in seconds. */
export function clock(seconds: number): string {
  const s = Math.max(0, Math.round(seconds))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

/** The first word of a name ("Jules" for "Jules Moreau"). */
export const firstOf = (name: string) => name.trim().split(/\s+/)[0] || name

/** Whether the member asked for less motion (scrolling then jumps instead of gliding). */
export function reducedMotion(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

/** Small inline icons in the prototype's stroke style (decorative). */
export function V8Icon({ name, size = 18, stroke = 2 }: { name: 'react' | 'film' | 'fire' | 'chev' | 'plus' | 'play' | 'heart' | 'quote'; size?: number; stroke?: number }) {
  const common = { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: stroke, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, 'aria-hidden': true, focusable: false }
  switch (name) {
    case 'react':
      return (
        <svg {...common}>
          <rect x="4" y="4" width="16" height="16" rx="5" />
          <path d="M4 14.5c5.5 0 6.5-5 16-5" />
        </svg>
      )
    // React under a post: a camera with a smile in it, as a reaction is a video of you (founder, Jan 2, 2027).
    case 'film':
      return (
        <svg {...common}>
          <rect x="1.5" y="5" width="14.5" height="14" rx="3" />
          <path d="m16 10.5 6.5-3.5v10L16 13.5M6.7 10v.3M10.8 10v.3M6 13.6c1.5 1.7 4 1.7 5.5 0" />
        </svg>
      )
    case 'fire':
      return (
        <svg {...common}>
          <path d="M12 3c.5 3.5 4.5 5.5 4.5 10a4.5 4.5 0 0 1-9 0c0-2 1-3.5 2-4.5.3 1.6 1.2 2.6 2.2 2.8C11.2 9 11 6 12 3Z" />
        </svg>
      )
    case 'chev':
      return (
        <svg {...common}>
          <path d="m6 9 6 6 6-6" />
        </svg>
      )
    case 'plus':
      return (
        <svg {...common}>
          <path d="M12 5v14M5 12h14" />
        </svg>
      )
    case 'play':
      return (
        <svg {...common} fill="currentColor" stroke="none">
          <path d="M8 5.5v13a1 1 0 0 0 1.5.86l11-6.5a1 1 0 0 0 0-1.72l-11-6.5A1 1 0 0 0 8 5.5Z" />
        </svg>
      )
    case 'quote':
      return (
        <svg {...common} fill="currentColor" stroke="none">
          <path d="M4 18v-5.5C4 8.4 6.2 5.6 10 5l.6 1.8C8.4 7.6 7.5 9 7.4 11H10v7H4Zm10 0v-5.5c0-4.1 2.2-6.9 6-7.5l.6 1.8c-2.2.8-3.1 2.2-3.2 4.2H20v7h-6Z" />
        </svg>
      )
    case 'heart':
      return (
        <svg {...common}>
          <path d="M12 20s-7.5-4.6-9.2-9.3C1.7 7.6 3.8 4.5 7 4.5c2 0 3.4 1.1 5 3 1.6-1.9 3-3 5-3 3.2 0 5.3 3.1 4.2 6.2C19.5 15.4 12 20 12 20Z" />
        </svg>
      )
  }
}

function WithPhotoSrc({ id, children }: { id: string; children: (src: string | null) => ReactNode }) {
  const { links } = usePhotoLinks(id)
  return <>{children(links?.feed ?? null)}</>
}

/** A photo post's feed link (shared with the card's own picture, so nothing extra is read), or null without an id. */
export function PhotoSrc({ id, children }: { id: string | null; children: (src: string | null) => ReactNode }) {
  return id ? <WithPhotoSrc id={id}>{children}</WithPhotoSrc> : <>{children(null)}</>
}
