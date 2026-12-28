import clsx from 'clsx'
import { useEffect, useId, useRef, type CSSProperties, type MouseEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Link } from 'react-router-dom'
import type { V8Field } from './v8Colour'

/**
 * v8 redesign (design_v3), the shared primitives for the screen PRs. Styles in designV8.css (section 7), which only
 * match while design_v3 is on. No screen uses these yet; designV8.test.tsx renders each one ("stories") in both skins.
 *
 * - V8ColourBlock: the post card shell: the block colour (a V8Field), a head slot (chip and More), the caption, the
 *   media, then the counts pill and the React pill. `layout` "light" (the light skin: caption over a rounded picture)
 *   or "dark" (the dark skin: the picture full width, fading into the field). Set from useV8Field (v8Colour.ts).
 * - V8Chip: the author chip (avatar, name, a small line), on a picture, a block or the ground.
 * - V8Pill: a 44px rounded control or label: white (React, Follow), block, primary, secondary or tint (interests).
 * - V8Counts and V8Count: the counts pill (likes, comments, reposts, save).
 * - V8ReactPill: the white React pill.
 * - V8GlassButton: a round glass icon button, 36px visible inside a 44px target, with an optional dot.
 * - V8Sheet: a bottom sheet over a scrim (a modal dialog: Escape and the scrim close it, focus moves in and back).
 * - V8Capsule: the reaction capsule: two overlapping circles, a 3px coloured ring and a corner badge.
 */

/** The CSS custom properties a block colour sets, for any element that sits on it. */
export function v8FieldStyle(f: V8Field): CSSProperties {
  return { '--v8-f': f.field, '--v8-t': f.text, '--v8-fs': f.strip, '--v8-pill': f.pill } as CSSProperties
}

type Clickable = {
  /** A route: renders a link. */
  to?: string
  /** Otherwise a button. */
  onClick?: (e: MouseEvent<HTMLElement>) => void
}

// ---------------------------------------------------------------------------

export function V8GlassButton({
  label,
  icon,
  to,
  onClick,
  dot = false,
  on = 'ground',
  size,
  pressed,
  className,
  testId,
}: Clickable & {
  /** The accessible name (also the tooltip). */
  label: string
  icon: ReactNode
  /** A small unread dot (decorative: say it in the label too). */
  dot?: boolean
  /** What it sits on: the page ground (glass), a picture (dark glass) or a colour block (its pill). */
  on?: 'ground' | 'media' | 'block'
  /** The visible circle, in px (36 by default; the target is never under 44). */
  size?: number
  pressed?: boolean
  className?: string
  testId?: string
}) {
  const style = size ? ({ '--v8-size': `${size}px` } as CSSProperties) : undefined
  const inner = (
    <>
      <span aria-hidden="true" className="contents">
        {icon}
      </span>
      {dot && <span aria-hidden="true" className="v8-glass-btn-dot" data-testid="v8-glass-dot" />}
    </>
  )
  const common = { 'aria-label': label, title: label, className: clsx('v8-glass-btn', className), 'data-on': on, 'data-testid': testId, style }
  if (to)
    return (
      <Link to={to} {...common} onClick={onClick}>
        {inner}
      </Link>
    )
  return (
    <button type="button" {...common} aria-pressed={pressed} onClick={onClick}>
      {inner}
    </button>
  )
}

// ---------------------------------------------------------------------------

export function V8Chip({
  avatar,
  name,
  meta,
  to,
  on = 'media',
  label,
  className,
}: {
  /** The picture (an <img> or the app's avatar), decorative: the name says who. */
  avatar?: ReactNode
  name: string
  meta?: string
  to?: string
  on?: 'media' | 'block' | 'ground'
  /** The link's name, when it should say more than the name and line. */
  label?: string
  className?: string
}) {
  const body = (
    <>
      {avatar && (
        <span aria-hidden="true" className="v8-chip-avatar">
          {avatar}
        </span>
      )}
      <span className="v8-chip-text">
        <b className="v8-chip-name">{name}</b>
        {meta && <small className="v8-chip-meta">{meta}</small>}
      </span>
    </>
  )
  if (to)
    return (
      <Link to={to} aria-label={label} className={clsx('v8-chip', className)} data-on={on} data-testid="v8-chip">
        {body}
      </Link>
    )
  return (
    <span className={clsx('v8-chip', className)} data-on={on} data-testid="v8-chip">
      {body}
    </span>
  )
}

// ---------------------------------------------------------------------------

export type V8PillTone = 'white' | 'block' | 'primary' | 'secondary' | 'outline' | 'tint'

export function V8Pill({
  children,
  tone = 'secondary',
  size = 'regular',
  to,
  onClick,
  pressed,
  current,
  colour,
  label,
  className,
  testId,
}: Clickable & {
  children: ReactNode
  tone?: V8PillTone
  size?: 'regular' | 'compact'
  /** A toggle's state (aria-pressed). */
  pressed?: boolean
  /** The current page among pills that are links (aria-current). */
  current?: boolean
  /** The tint pill's colour (its 22% tint and dot). */
  colour?: string
  label?: string
  className?: string
  testId?: string
}) {
  const style = colour ? ({ '--v8-pc': colour } as CSSProperties) : undefined
  const common = { className: clsx('v8-pill', className), 'data-tone': tone, 'data-size': size, 'aria-label': label, 'data-testid': testId, style }
  if (to)
    return (
      <Link to={to} {...common} aria-current={current ? 'page' : undefined} onClick={onClick}>
        {children}
      </Link>
    )
  if (onClick || pressed !== undefined)
    return (
      <button type="button" {...common} aria-pressed={pressed} onClick={onClick}>
        {children}
      </button>
    )
  return <span {...common}>{children}</span>
}

const noop = () => undefined

/** The white React pill. */
export function V8ReactPill({ onClick, to, label = 'React', size = 'regular' }: Clickable & { label?: string; size?: 'regular' | 'compact' }) {
  return (
    <V8Pill tone="white" size={size} to={to} onClick={onClick ?? (to ? undefined : noop)} testId="v8-react">
      <ReactGlyph />
      {label}
    </V8Pill>
  )
}

/** Two overlapping rounded squares: the React glyph (the prototype's "react" icon). */
export function ReactGlyph() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <rect x="3" y="3" width="12" height="12" rx="4" />
      <path d="M9 15v2a4 4 0 0 0 4 4h4a4 4 0 0 0 4-4v-4a4 4 0 0 0-4-4h-2" />
    </svg>
  )
}

// ---------------------------------------------------------------------------

export type V8CountItem = {
  icon: ReactNode
  /** The figure shown (already formatted), or nothing (Save). */
  value?: string
  /** The accessible name, saying the figure in words ("20 likes, like"). */
  label: string
  onClick?: () => void
  pressed?: boolean
}

export function V8Counts({ items, className }: { items: readonly V8CountItem[]; className?: string }) {
  return (
    <span className={clsx('v8-counts', className)} data-testid="v8-counts">
      {items.map((it) => (
        <V8Count key={it.label} {...it} />
      ))}
    </span>
  )
}

export function V8Count({ icon, value, label, onClick, pressed }: V8CountItem) {
  const inner = (
    <>
      <span aria-hidden="true" className="contents">
        {icon}
      </span>
      {value !== undefined && <span aria-hidden="true">{value}</span>}
    </>
  )
  if (onClick)
    return (
      <button type="button" className="v8-count" aria-label={label} aria-pressed={pressed} onClick={onClick}>
        {inner}
      </button>
    )
  return (
    <span className="v8-count" role="img" aria-label={label}>
      {inner}
    </span>
  )
}

// ---------------------------------------------------------------------------

export function V8ColourBlock({
  field,
  layout,
  head,
  caption,
  captionId,
  media,
  counts,
  react,
  children,
  label,
  className,
  testId,
}: {
  field: V8Field
  /** "light": caption over a rounded picture (the light skin); "dark": the picture full width, fading into the field. */
  layout: 'light' | 'dark'
  /** The head row: the chip and the More button. */
  head?: ReactNode
  /** The headline, set in Archivo 900 capitals (screen readers get it as typed). */
  caption?: string
  captionId?: string
  /** The picture or video (filling its frame). None for a text post. */
  media?: ReactNode
  /** The counts pill (V8Counts). */
  counts?: ReactNode
  /** The React pill (V8ReactPill). */
  react?: ReactNode
  /** Extra content under the caption (a text post's body). */
  children?: ReactNode
  /** The card's accessible name; defaults to the caption. */
  label?: string
  className?: string
  testId?: string
}) {
  const autoId = useId()
  const capId = captionId ?? `v8-cap-${autoId}`
  const cap = caption ? (
    <h3 id={capId} className="v8-cap">
      {caption}
    </h3>
  ) : null
  const actions =
    counts || react ? (
      <div className="v8-block-actions">
        {counts}
        {react}
      </div>
    ) : null
  const textOnly = !media
  return (
    <article
      className={clsx('v8-block', className)}
      data-layout={layout}
      data-text={textOnly ? '' : undefined}
      data-source={field.source}
      aria-labelledby={label ? undefined : caption ? capId : undefined}
      aria-label={label}
      style={v8FieldStyle(field)}
      data-testid={testId ?? 'v8-block'}
    >
      {layout === 'light' || textOnly ? (
        <div className={textOnly && layout === 'dark' ? 'v8-block-body' : undefined}>
          {head && <div className="v8-block-head">{head}</div>}
          {cap}
          {children}
          {media && <div className="v8-block-media">{media}</div>}
          {actions}
        </div>
      ) : (
        <>
          <div className="v8-block-media">
            {media}
            <div aria-hidden="true" className="v8-block-fade" />
          </div>
          {head && <div className="v8-block-head">{head}</div>}
          <div className="v8-block-body">
            {cap}
            {children}
            {actions}
          </div>
        </>
      )}
    </article>
  )
}

// ---------------------------------------------------------------------------

export function V8Capsule({
  ring,
  ringText = '#101A36',
  faces,
  badge,
  name,
  sub,
  label,
  to,
  onClick,
  size = 'regular',
}: Clickable & {
  /** The ring and badge colour (light: a palette colour; dark: the reaction's sampled field). */
  ring: string
  /** The badge's text colour on the ring (navy or white, AA on it). */
  ringText?: string
  /** Two pictures: the reactor's face, then the original or the reaction (decorative). */
  faces: readonly [ReactNode, ReactNode]
  /** The corner badge: a duration ("0:06") or a count ("2.1k"), with its icon. */
  badge?: ReactNode
  /** The line under it (the reactor's first name). */
  name?: string
  /** The small line (on Jules's post; Video reaction). */
  sub?: string
  /** The accessible name ("Benny reacted to Jules Moreau"). */
  label: string
  size?: 'regular' | 'big'
}) {
  const style = { '--v8-ring': ring, '--v8-ringt': ringText } as CSSProperties
  const body = (
    <>
      <span className="v8-capsule" data-size={size} style={style} aria-hidden="true">
        <span className="v8-capsule-face">{faces[0]}</span>
        <span className="v8-capsule-face">{faces[1]}</span>
        {badge && <b className="v8-capsule-badge">{badge}</b>}
      </span>
      {name && (
        <span className="v8-capsule-name" aria-hidden="true">
          {name}
          {sub && <small className="v8-capsule-sub">{sub}</small>}
        </span>
      )}
    </>
  )
  if (to)
    return (
      <Link to={to} className="v8-capsule-wrap" aria-label={label} onClick={onClick} data-testid="v8-capsule">
        {body}
      </Link>
    )
  return (
    <button type="button" className="v8-capsule-wrap" aria-label={label} onClick={onClick} data-testid="v8-capsule">
      {body}
    </button>
  )
}

// ---------------------------------------------------------------------------

export function V8Sheet({
  open,
  onClose,
  title,
  sub,
  children,
  testId,
}: {
  open: boolean
  onClose: () => void
  /** The title (the dialog's name). */
  title: string
  sub?: string
  children?: ReactNode
  testId?: string
}) {
  const ref = useRef<HTMLDivElement>(null)
  const titleId = useId()
  // The latest onClose, so a new function each render does not re-run the effect (and move focus).
  const close = useRef(onClose)
  close.current = onClose
  useEffect(() => {
    if (!open) return
    const before = document.activeElement as HTMLElement | null
    ref.current?.focus({ preventScroll: true })
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        close.current()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
      before?.focus?.({ preventScroll: true })
    }
  }, [open])
  if (!open) return null
  // Drawn at the end of the page (a portal), never inside the screen that opened it: an ancestor with a transform (a
  // page's entry animation) or its own stacking would otherwise hold the fixed sheet and its scrim, and React on the
  // post page opened a sheet out of sight (founder report, Dec 26).
  const sheet = (
    <>
      <div className="v8-scrim" aria-hidden="true" onClick={onClose} data-testid="v8-scrim" />
      <div ref={ref} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1} className="v8-sheet" data-testid={testId ?? 'v8-sheet'}>
        <div className="v8-sheet-grab" aria-hidden="true" />
        <h2 id={titleId} className="v8-sheet-title">
          {title}
        </h2>
        {sub && <p className="v8-sheet-sub">{sub}</p>}
        {children}
      </div>
    </>
  )
  return typeof document === 'undefined' ? sheet : createPortal(sheet, document.body)
}
