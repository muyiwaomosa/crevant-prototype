import clsx from 'clsx'
import { useEffect, type ReactNode } from 'react'
import { ChevronLeft } from 'lucide-react'
import { useBack } from '../navigation'
import { effectiveThemeChoice, resolvesDark, useDeviceDark, useThemeChoice, useThemeChosen } from '../theme'
import type { V8Skin } from '../v8Colour'
import { V8GlassButton } from '../v8Primitives'
import './other.css'

/**
 * v8 redesign (design_v3), the "Other" screens (post, reaction, React, Top reactions, Activity, Insights, Settings,
 * Clique, Welcome): shared pieces. Styles in other.css, whose selectors all start with :root[data-design-v3], so with
 * the switch off nothing here matches and the app is exactly as before. Nothing here renders unless a screen chose
 * the v8 path with useDesignV3On().
 */

/** The skin the app shows now: dark when the theme setting resolves to dark (the root's data-theme), else light. */
export function useV8Skin(): V8Skin {
  return resolvesDark(effectiveThemeChoice(useThemeChoice(), useThemeChosen(), true), useDeviceDark()) ? 'dark' : 'light'
}

/**
 * The v8 back header of a pushed screen (F12): a round glass Back, the title in the middle and an optional action on
 * the right. `clear` sits over media (dark glass, white). The page that renders it is a "push" page: other.css hides
 * the shell's own header and Back while it is on screen (the prototype's push screens have only this bar).
 */
export function V8BackBar({
  parent,
  title,
  titleHidden = false,
  end,
  clear = false,
  backLabel = 'Back',
  testId = 'v8-backbar',
}: {
  /** Where Back goes when there is no page of the app to go back to. */
  parent: string
  title?: string
  /** The title is said by a big title below (Insights, Top reactions): shown only to screen readers here. */
  titleHidden?: boolean
  end?: ReactNode
  clear?: boolean
  backLabel?: string
  testId?: string
}) {
  const back = useBack(parent)
  return (
    <div className="v8o-backbar" data-clear={clear ? '' : undefined} data-v8-push="" data-testid={testId}>
      <V8GlassButton label={backLabel} icon={<ChevronLeft strokeWidth={2.4} />} onClick={back} on={clear ? 'media' : 'ground'} testId="nav-back" />
      {title && (
        <span className={clsx('v8o-backbar-title', titleHidden && 'sr-only')} aria-hidden={titleHidden ? undefined : 'true'}>
          {title}
        </span>
      )}
      <span className="v8o-backbar-end">{end}</span>
    </div>
  )
}

/** The big Archivo title and its sub line (F22), for Top reactions, Insights and Your Clique. */
export function V8BigTitle({ title, sub, id }: { title: string; sub?: ReactNode; id?: string }) {
  return (
    <div className="v8o-bigt">
      <h1 id={id} className="v8-title">
        {title}
      </h1>
      {sub && <p className="v8o-bigt-sub">{sub}</p>}
    </div>
  )
}

/** "1.2k", "860": the prototype's short counts (likes on Top reactions). */
export function shortCount(n: number): string {
  if (!Number.isFinite(n) || n < 0) return '0'
  if (n < 1000) return String(Math.trunc(n))
  if (n < 10_000) return `${(Math.floor(n / 100) / 10).toFixed(1).replace(/\.0$/, '')}k`
  if (n < 1_000_000) return `${Math.floor(n / 1000)}k`
  return `${(Math.floor(n / 100_000) / 10).toFixed(1).replace(/\.0$/, '')}M`
}

/** "0:06", "1:04": a duration in whole seconds. */
export function clock(seconds: number | null | undefined): string | null {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds) || seconds < 0) return null
  const s = Math.round(seconds)
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

/**
 * The post's first line as its v8 headline, and the rest as its body (H10: real posts have no separate headline). A
 * first line longer than `max` breaks at its last comma, colon, semicolon or dash before `max`, the rest going to the
 * body, so no words are lost to the headline's clamp; with no such break the whole line is the headline.
 */
export function splitHeadline(body: string, max = 60): { head: string; rest: string } {
  const text = body.trim()
  if (!text) return { head: '', rest: '' }
  const nl = text.indexOf('\n')
  const first = (nl === -1 ? text : text.slice(0, nl)).trim()
  const after = nl === -1 ? '' : text.slice(nl + 1).trim()
  if (first.length <= max) return { head: first, rest: after }
  const window = first.slice(0, max)
  const sentence = /^(.{12,}?[.!?])\s/.exec(first)
  if (sentence && sentence[1].length <= max) return { head: sentence[1], rest: [first.slice(sentence[1].length).trim(), after].filter(Boolean).join('\n') }
  const cut = Math.max(window.lastIndexOf(', '), window.lastIndexOf(': '), window.lastIndexOf('; '), window.lastIndexOf(' – '), window.lastIndexOf(' — '), window.lastIndexOf(' - '))
  if (cut >= 12) {
    const head = first.slice(0, cut).trim()
    const tail = first.slice(cut + 1).replace(/^[\s–—-]+/, '').trim()
    return { head, rest: [tail, after].filter(Boolean).join('\n') }
  }
  return { head: first, rest: after }
}

/** The dark the status bar takes over a full-bleed picture (white status text), the prototype's media scrim. */
export const V8_ON_MEDIA_BAR = '#0d1426'

/**
 * F13: while a screen opens on a full-bleed picture (post page, reaction page), the browser's bar (theme-color: Android
 * Chrome, the installed app) turns dark so its status text is white over the media; once the page has scrolled past
 * `until` px it goes back to the ground colour design_v3 set (designV2.ts), and it is put back on leaving.
 */
export function useV8StatusOverMedia(active: boolean, until = 240): void {
  useEffect(() => {
    if (!active) return
    const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')
    if (!meta) return
    const ground = meta.content
    const apply = () => {
      meta.content = window.scrollY < until ? V8_ON_MEDIA_BAR : ground
    }
    apply()
    window.addEventListener('scroll', apply, { passive: true })
    return () => {
      window.removeEventListener('scroll', apply)
      meta.content = ground
    }
  }, [active, until])
}
