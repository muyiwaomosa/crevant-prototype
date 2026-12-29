import clsx from 'clsx'
import { createContext, useCallback, useContext, useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Link } from 'react-router-dom'
import { BadgeCheck, CheckCircle2, Info, TriangleAlert, X } from 'lucide-react'
import type { Creator } from '../types'
import { useSwipeToDismiss } from './swipeDismiss'
import './sheet-v8.css'

// ---------------------------------------------------------------------------
// Avatar (SP-UX-001 UX-08): the one avatar in the app. A fixed square box
// (inline-flex, aspect-square, overflow-hidden, leading-none) holds either
// the picture (object-cover) or initials, so it never takes the height of a
// text line. The ring is drawn on the avatar itself as an outer box-shadow:
// it is concentric by construction and never moves or resizes the picture.
// If the picture fails to load, the initials show instead.

/** Apricot, seafoam, cobalt and sand tints, each with ink that reads on it (WCAG AA). */
const INITIAL_TINTS = [
  ['#f6d9c4', '#5a2a0b'],
  ['#cfe7df', '#173f37'],
  ['#dce4f6', '#172f70'],
  ['#efe4cf', '#46391c'],
] as const

/**
 * none: no ring. surface: a gap in the surface colour and a warm hairline,
 * to lift the avatar off photos and tints. cobalt: the active or own avatar.
 * clique: the seafoam ring of the Clique (6.3).
 */
export type AvatarRing = 'none' | 'surface' | 'cobalt' | 'clique'

const RING_COLOUR: Record<Exclude<AvatarRing, 'none'>, string> = {
  surface: 'var(--color-hairline)',
  cobalt: 'var(--color-brand-600)',
  clique: 'var(--color-sp-secondary)',
}

/**
 * The ring as an outer box-shadow, scaled with the avatar: a gap in the
 * surface colour (--avatar-gap, white by default; set it to the background
 * the avatar sits on), then the ring. Zero offsets and no blur: concentric.
 */
export function avatarRingShadow(ring: AvatarRing, size: number): string | undefined {
  if (ring === 'none') return undefined
  // The approved preview: 2px of surface then the ring out to 3.5px; on the profile picture 4px then out to 6px.
  const [gap, outer] = size >= 64 ? [4, 6] : [2, 3.5]
  return `0 0 0 ${gap}px var(--avatar-gap, var(--color-card)), 0 0 0 ${outer}px ${RING_COLOUR[ring]}`
}

export function Avatar({
  name,
  hue,
  src,
  size = 40,
  ring = 'none',
  shape = 'circle',
  className,
}: {
  name: string
  hue: number
  src?: string
  size?: number
  ring?: AvatarRing
  /** circle everywhere; rounded (radius 28 at 88px, scaled) for the profile picture (6.2). */
  shape?: 'circle' | 'rounded'
  className?: string
}) {
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join('')
  const [failed, setFailed] = useState<string | null>(null)
  const picture = !!src && failed !== src
  const tint = INITIAL_TINTS[hue % INITIAL_TINTS.length]
  return (
    <span
      aria-hidden="true"
      data-avatar={picture ? 'picture' : 'initials'}
      data-ring={ring}
      className={clsx(
        'relative inline-flex aspect-square shrink-0 select-none items-center justify-center overflow-hidden align-middle font-display font-extrabold leading-none',
        shape === 'circle' ? 'rounded-full' : undefined,
        picture && 'bg-ink-100',
        className,
      )}
      style={{
        width: size,
        height: size,
        borderRadius: shape === 'rounded' ? Math.round(size * 0.32) : undefined,
        fontSize: Math.max(10, Math.round(size * 0.36)),
        boxShadow: avatarRingShadow(ring, size),
        // SP-UAT-001: a member without a photo gets one of the brand tints with ink initials, not an arbitrary colour.
        ...(picture ? null : { background: tint[0], color: tint[1] }),
      }}
    >
      {picture ? (
        // Keyed by the link: a replaced picture (always a new signed link to a new file) gets a fresh element, so the old image is never kept.
        <img
          key={src}
          src={src}
          onError={() => setFailed(src)}
          loading="lazy"
          decoding="async"
          alt=""
          aria-hidden="true"
          width={size}
          height={size}
          className="block h-full w-full object-cover"
        />
      ) : (
        initials
      )}
    </span>
  )
}

export function CreatorAvatar({ creator, size = 40, ring, className }: { creator: Creator; size?: number; ring?: AvatarRing; className?: string }) {
  return <Avatar name={creator.name} hue={creator.hue} src={creator.avatar} size={size} ring={ring} className={className} />
}

export function CreatorName({ creator, className, linked = true }: { creator: Creator; className?: string; linked?: boolean }) {
  const inner = (
    <>
      <span className="truncate">{creator.name}</span>
      {!creator.isSelf && <BadgeCheck className="h-4 w-4 shrink-0 text-brand-500" aria-label="Demo creator" />}
      {creator.isSelf && (
        <span className="rounded-full bg-ink-100 px-1.5 py-0.5 text-caption font-semibold uppercase leading-none tracking-wide text-ink-600">
          You
        </span>
      )}
    </>
  )
  const cls = clsx('inline-flex min-w-0 items-center gap-1 font-semibold text-ink-900', className)
  return linked ? (
    <Link to={`/creator/${creator.id}`} className={clsx(cls, 'hover:underline')}>
      {inner}
    </Link>
  ) : (
    <span className={cls}>{inner}</span>
  )
}

// ---------------------------------------------------------------------------
// Icons (6.2): lucide, stroke 2, 20px for actions and 22px for navigation,
// centred on a 40px (actions) or 48px (navigation) target.

export const ICON_ACTION = 'size-5'
export const ICON_NAV = 'size-5.5'

/** A square icon-only button: 40px for actions, 48px for navigation. Give it an aria-label. */
export function iconButtonClass(tone: 'plain' | 'tint' | 'on-primary' = 'plain', size: 40 | 48 = 40) {
  return clsx(
    'inline-grid shrink-0 place-items-center rounded-full transition-colors duration-150 ease-out disabled:opacity-50',
    size === 40 ? 'size-10' : 'size-12',
    tone === 'plain' && 'text-ink-700 hover:bg-ink-100 hover:text-ink-900',
    tone === 'tint' && 'bg-brand-50 text-brand-700 hover:bg-brand-100',
    tone === 'on-primary' && 'text-white hover:bg-white/12 focus-visible:outline-white',
  )
}

// ---------------------------------------------------------------------------
// Buttons. One hierarchy: primary (the cobalt pill, one per view: radius
// 999, 9px 16px, 14px at 650, at least 40px), secondary (white with a
// hairline), tint (the preview's .btn.ghost: cobalt on the pill tint),
// ghost (text only), plus spark and danger. Small buttons keep a 40px target.

type ButtonVariant = 'primary' | 'secondary' | 'tint' | 'ghost' | 'spark' | 'danger' | 'seafoam'

export function buttonClass(variant: ButtonVariant = 'primary', size: 'sm' | 'md' | 'lg' = 'md') {
  return clsx(
    'relative inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-full font-[650] transition duration-150 ease-out motion-safe:active:scale-[0.97] disabled:opacity-50 disabled:active:scale-100',
    // A 32px button still has a 40px target.
    size === 'sm' && "h-8 px-3.5 text-sm before:absolute before:inset-x-0 before:-inset-y-1 before:content-['']",
    size === 'md' && 'min-h-10 px-4 py-[9px] text-sm leading-[1.5]',
    size === 'lg' && 'min-h-[50px] px-4 py-[9px] text-base leading-[1.5]',
    variant === 'primary' && 'bg-brand-600 text-paper hover:bg-brand-500 active:bg-brand-700',
    variant === 'secondary' && 'border border-ink-200 bg-card text-ink-800 hover:border-ink-300 hover:bg-ink-50',
    variant === 'tint' && 'bg-sp-secondary-tint text-brand-600 hover:brightness-95',
    variant === 'ghost' && 'text-ink-700 hover:bg-ink-100',
    variant === 'spark' && 'bg-spark-400 text-on-accent-2 hover:bg-spark-300',
    variant === 'danger' && 'bg-danger text-white hover:bg-danger/90',
    // Dark type on seafoam, the token pair (on-accent-2 on accent-2) that reads AA in light and dark. Its own variant,
    // not "secondary" plus overrides: secondary's text-ink-800 wins the cascade and is soft white in dark.
    variant === 'seafoam' && 'bg-accent-2 text-on-accent-2 hover:brightness-95',
  )
}

export function Button({
  variant = 'primary',
  size = 'md',
  className,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant; size?: 'sm' | 'md' | 'lg' }) {
  return <button type="button" className={clsx(buttonClass(variant, size), className)} {...props} />
}

// ---------------------------------------------------------------------------
// Connection Points visuals

export function SparkIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <circle cx="12" cy="12" r="11" fill="var(--color-spark-400)" />
      <path d="M12 5.5l1.7 4.8 4.8 1.7-4.8 1.7-1.7 4.8-1.7-4.8-4.8-1.7 4.8-1.7z" fill="#fff" />
    </svg>
  )
}

export function CPAmount({ value, className }: { value: number; className?: string }) {
  return (
    <span className={clsx('inline-flex items-center gap-1 font-semibold tabular-nums', className)}>
      <SparkIcon className="h-4 w-4" />
      {value.toLocaleString()} CP
    </span>
  )
}

export function DemoTag({ children = 'Demo', className }: { children?: ReactNode; className?: string }) {
  return (
    <span
      className={clsx(
        'inline-flex items-center rounded-full border border-dashed border-ink-300 px-2 py-0.5 text-caption font-semibold uppercase tracking-wide text-ink-500',
        className,
      )}
    >
      {children}
    </span>
  )
}

// ---------------------------------------------------------------------------
// Chip (the preview's .chip: 11px at 700, radius 999, 2px 7px): a small label. clique is the seafoam chip of the
// Clique (6.3); on-media sits on a photo.

export type ChipTone = 'neutral' | 'cobalt' | 'clique' | 'accent' | 'on-media'

export function Chip({ tone = 'neutral', icon, children, className }: { tone?: ChipTone; icon?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <span
      data-chip={tone}
      className={clsx(
        'inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-[7px] py-0.5 text-micro font-bold leading-[1.5] tracking-[0.02em] [&_svg]:size-3 [&_svg]:shrink-0',
        tone === 'neutral' && 'bg-ink-100 text-ink-700',
        tone === 'cobalt' && 'bg-brand-50 text-brand-700',
        tone === 'clique' && 'bg-chip-bg text-accent-2-text',
        tone === 'accent' && 'bg-spark-100 text-spark-700',
        tone === 'on-media' && 'bg-sp-accent text-on-accent-2',
        className,
      )}
    >
      {icon}
      {children}
    </span>
  )
}

export function Notice({ children, className, tone = 'neutral' }: { children: ReactNode; className?: string; tone?: 'neutral' | 'spark' | 'brand' }) {
  return (
    <div
      className={clsx(
        'flex gap-2.5 rounded-2xl px-4 py-3 text-sm leading-relaxed',
        tone === 'neutral' && 'bg-ink-100/70 text-ink-700',
        tone === 'spark' && 'bg-spark-50 text-spark-700 ring-1 ring-spark-200',
        tone === 'brand' && 'bg-brand-50 text-brand-800 ring-1 ring-brand-100',
        className,
      )}
    >
      <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <div>{children}</div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Card (the preview's .post): white, radius 22, a 1px #ece7dc border and the
// one soft cobalt-tinted shadow.

export const cardClass = 'rounded-card border border-card-edge bg-card shadow-card'

export function Card({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={clsx(cardClass, className)}>{children}</div>
}

export function PageHeader({ title, subtitle, action }: { title: string; subtitle?: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-5 flex items-end justify-between gap-4">
      <div className="min-w-0">
        <h1 className="font-display text-title-lg font-extrabold leading-[1.1] tracking-[-0.02em] text-ink-900">{title}</h1>
        {subtitle && <p className="mt-1 text-body leading-snug text-ink-500">{subtitle}</p>}
      </div>
      {action}
    </div>
  )
}

export function EmptyState({ icon, title, body, action }: { icon: ReactNode; title: string; body: ReactNode; action?: ReactNode }) {
  return (
    <Card className="flex flex-col items-center px-6 py-10 text-center">
      <div className="mb-3 grid h-14 w-14 place-items-center rounded-2xl bg-brand-50 text-brand-600">{icon}</div>
      <h2 className="font-display text-lg font-bold text-ink-900">{title}</h2>
      <p className="mt-1 max-w-sm text-sm leading-relaxed text-ink-500">{body}</p>
      {action && <div className="mt-5">{action}</div>}
    </Card>
  )
}

// ---------------------------------------------------------------------------
// Skeletons (6.5): loading never shifts the layout, so every placeholder has
// a fixed height. Decorative; the region that loads says so once.

export function Skeleton({ className, height = 12, width, round = false }: { className?: string; height?: number; width?: number | string; round?: boolean }) {
  return (
    <span
      aria-hidden="true"
      data-skeleton=""
      className={clsx('block shrink-0 bg-ink-100 motion-safe:animate-pulse', round ? 'rounded-full' : 'rounded-input', className)}
      style={{ height, width: round ? height : width }}
    />
  )
}

/** A post card while it loads: the same 22px card, a byline, two lines and a 4:3 media slot. */
export function SkeletonCard({ media = true, label = 'Loading' }: { media?: boolean; label?: string }) {
  return (
    <div role="status" aria-label={label} className={clsx(cardClass, 'p-4')} data-testid="skeleton-card">
      <div className="flex items-center gap-3">
        <Skeleton round height={40} />
        <div className="flex-1 space-y-2">
          <Skeleton height={12} width="45%" />
          <Skeleton height={10} width="30%" />
        </div>
      </div>
      <div className="mt-4 space-y-2">
        <Skeleton height={12} />
        <Skeleton height={12} width="80%" />
      </div>
      {media && <span aria-hidden="true" className="mt-4 block aspect-[4/3] rounded-media bg-ink-100 motion-safe:animate-pulse" />}
    </div>
  )
}

export function Tabs<T extends string>({
  tabs,
  value,
  onChange,
  label,
}: {
  tabs: Array<{ id: T; label: string; count?: number }>
  value: T
  onChange: (id: T) => void
  label: string
}) {
  return (
    <div role="tablist" aria-label={label} className="no-scrollbar mb-4 flex gap-1 relative overflow-x-auto rounded-full bg-ink-100/80 p-1">
      {tabs.map((t) => (
        <button
          key={t.id}
          role="tab"
          type="button"
          aria-selected={value === t.id}
          onClick={() => onChange(t.id)}
          className={clsx(
            'flex h-10 flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-3 text-sm font-semibold transition',
            value === t.id ? 'bg-white text-ink-900 shadow-sm' : 'text-ink-500 hover:text-ink-800',
          )}
        >
          {t.label}
          {t.count !== undefined && <span className="text-xs font-medium text-ink-500">{t.count}</span>}
        </button>
      ))}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Sheet (the preview's .sheet): a bottom sheet on phones, radius 26 at the
// top, that rises (240ms, none with reduced motion); from 900px a centred
// 440px dialog, radius 22. The scrim is rgb(15 20 27 / .42). Focus moves in, stays in, and goes
// back where it was; Escape, the close button and the scrim close it. Modal is the same sheet.
// On phones the handle area (the grabber and the title row) drags: swipe down
// to dismiss, as in familiar apps (swipeDismiss.ts).
// The sheet is drawn at the top of the page (a portal into document.body), not
// where it is declared: a sheet opened from a menu (Support on a profile, a
// post's More menu) would otherwise sit inside that menu's layer, under the
// floating member bar on phones, which then takes taps meant for the sheet's
// bottom buttons. Menus that close on outside taps treat a tap inside a sheet
// as inside (isInSheet). The layer carries the members area's base text (body
// size, 1.5 line height), which a sheet used to inherit from the shell.

export function Sheet({
  open,
  onClose,
  title,
  description,
  above,
  children,
  footer,
  testId = 'sheet',
  side = false,
}: {
  open: boolean
  onClose: () => void
  title: string
  /** The dialog's data-testid ("sheet" unless a caller names it). */
  testId?: string
  /** One line under the title, announced as the dialog's description. */
  description?: ReactNode
  /** One short line over the title (what just happened). */
  above?: ReactNode
  children: ReactNode
  /** Actions pinned under the content (they stay visible while it scrolls). */
  footer?: ReactNode
  /**
   * SP-PRODUCT-004 (desktop conversation concept): from 900px, a full-height 420px panel on the right under the header,
   * over a light scrim, so what it is about stays in view on the left. A bottom sheet on phones and tablets as usual.
   */
  side?: boolean
}) {
  const ref = useRef<HTMLDivElement>(null)
  const scrimRef = useRef<HTMLDivElement>(null)
  const titleId = useId()
  const descriptionId = useId()
  // The latest onClose, read at the moment it is needed. Callers often pass a
  // new function on every render; keeping it out of the open effect's
  // dependencies means a parent re-render never re-runs that effect, so focus
  // moves to the sheet only when it opens (and back only when it closes), never
  // mid-interaction (for example while arrow keys crop a picture).
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose
  const close = useCallback(() => onCloseRef.current(), [])
  const swipe = useSwipeToDismiss({ sheet: ref, scrim: scrimRef, onDismiss: close })
  useEffect(() => {
    if (!open) return
    const prev = document.activeElement as HTMLElement | null
    const onKey = (e: KeyboardEvent) => {
      // A sheet opened from inside another one (a comment's options over the conversation) answers first: only the
      // topmost layer closes on Escape or keeps Tab inside it.
      const layers = document.querySelectorAll('[data-sheet-layer]')
      if (ref.current && layers.length > 1 && !layers[layers.length - 1].contains(ref.current)) return
      if (e.key === 'Escape') return onCloseRef.current()
      // Keep keyboard focus inside the dialog while it is open.
      if (e.key !== 'Tab' || !ref.current) return
      const focusables = ref.current.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
      )
      if (focusables.length === 0) return
      const first = focusables[0]
      const last = focusables[focusables.length - 1]
      const active = document.activeElement
      if (e.shiftKey && (active === first || active === ref.current)) {
        e.preventDefault()
        last.focus()
      } else if (!e.shiftKey && active === last) {
        e.preventDefault()
        first.focus()
      }
    }
    document.addEventListener('keydown', onKey)
    document.body.style.overflow = 'hidden'
    ref.current?.focus()
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = ''
      // SP-PRODUCT-004: back to where the member was, without scrolling the page to the returned focus.
      if (prev?.isConnected) prev.focus?.({ preventScroll: true })
    }
  }, [open])

  if (!open) return null
  return createPortal(
    <div
      data-sheet-layer=""
      data-side={side || undefined}
      className={clsx(
        // Above every full-screen layer too (Create's photo step is z-60): a sheet is always opened from what is under it.
        'fixed inset-0 z-[65] flex items-end justify-center text-body leading-[1.5]',
        side ? 'desk:top-[calc(4rem_+_env(safe-area-inset-top))] desk:items-stretch desk:justify-end' : 'desk:items-center desk:p-6',
      )}
    >
      <div
        ref={scrimRef}
        data-sheet-part="scrim"
        className={clsx('absolute inset-0 bg-[rgb(15_20_27/0.42)] motion-safe:animate-fade', side && 'desk:bg-[rgb(15_20_27/0.12)]')}
        onClick={close}
        aria-hidden="true"
      />
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        aria-describedby={description ? descriptionId : undefined}
        tabIndex={-1}
        data-testid={testId}
        data-sheet-part="panel"
        className={clsx(
          'relative flex max-h-[88dvh] w-full flex-col overflow-hidden rounded-t-[26px] bg-surface-elevated outline-none motion-safe:animate-sheet',
          side ? 'desk:max-h-none desk:w-[420px] desk:rounded-none desk:border-l desk:border-hairline desk:shadow-sheet' : 'desk:w-[440px] desk:rounded-card',
        )}
      >
        {/* The handle area: the grabber and the title row drag the sheet down on phones (no page scroll while dragging). */}
        <div {...swipe} data-testid="sheet-handle" className="shrink-0 touch-none select-none desk:touch-auto desk:select-auto">
        <span aria-hidden="true" data-testid="sheet-grabber" data-sheet-part="grabber" className="mx-auto mb-1 mt-2.5 block h-[5px] w-10 shrink-0 rounded-full bg-ink-200 desk:hidden" />
        <div className="flex shrink-0 items-start justify-between gap-4 px-[18px] pb-3 pt-2">
          <div className="min-w-0">
            {above}
            <h2 id={titleId} data-sheet-part="title" className="font-display text-title font-bold leading-tight text-ink-900">
              {title}
            </h2>
            {description && (
              <p id={descriptionId} data-sheet-part="description" className="mt-1 text-sm leading-snug text-ink-600">
                {description}
              </p>
            )}
          </div>
          <button type="button" onClick={close} className={clsx(iconButtonClass(), '-mr-2 -mt-1.5 text-ink-500')} aria-label="Close" data-sheet-part="close">
            <X className={ICON_ACTION} aria-hidden="true" />
          </button>
        </div>
        </div>
        <div className={clsx('min-h-0 overflow-y-auto px-[18px]', footer ? 'pb-4' : 'pb-[max(22px,env(safe-area-inset-bottom))]')}>{children}</div>
        {footer && <div className="shrink-0 border-t border-hairline px-[18px] pb-[max(22px,env(safe-area-inset-bottom))] pt-3">{footer}</div>}
      </div>
    </div>,
    document.body,
  )
}

/** Whether an event's target is inside an open sheet (drawn in its own top layer, outside any menu that opened it). */
export function isInSheet(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest('[data-sheet-layer]') !== null
}

/** The dialog every screen already uses: now the signature Sheet. */
export function Modal({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  return (
    <Sheet open={open} onClose={onClose} title={title}>
      {children}
    </Sheet>
  )
}

// ---------------------------------------------------------------------------
// Toast (the preview's .toast). One look everywhere: ink, ivory text,
// radius 14, 12px 14px, 14px text; 92px from the bottom on phones (above the
// floating navigation), bottom right and 360px wide from 900px. ToastRegion is the live region; ToastProvider and useToast give
// the members area a way to show one. src/components/Toasts.tsx (the tour)
// renders through the same pieces.

export type ToastTone = 'success' | 'info' | 'warn' | 'danger' | 'earn'
/** `action`: one short button in the toast (Undo), which also dismisses it. */
export type ToastInput = { tone?: ToastTone; title: string; body?: ReactNode; points?: number; action?: { label: string; onClick: () => void } }

export function ToastRegion({ children }: { children: ReactNode }) {
  return (
    <div
      aria-live="polite"
      data-testid="toast-region"
      className="pointer-events-none fixed inset-x-4 bottom-[calc(env(safe-area-inset-bottom)+92px)] z-[60] flex flex-col items-stretch gap-2 desk:inset-x-auto desk:bottom-6 desk:right-6 desk:w-[360px]"
    >
      {children}
    </div>
  )
}

export function Toast({ tone = 'success', title, body, points, action, onDismiss }: ToastInput & { onDismiss?: () => void }) {
  // SP-PRODUCT-004A: icon | (title on one line, then the body and the action on their own rows) | dismiss, on the
  // toast surface (white in light, elevated navy in dark) with its own text colour and a seafoam icon and action.
  return (
    <div
      role={tone === 'danger' ? 'alert' : 'status'}
      data-tone={tone}
      className="pointer-events-auto grid w-full grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-x-2.5 rounded-[14px] bg-surface-toast px-3.5 py-3 text-sm text-toast-text shadow-toast motion-safe:animate-toast"
      data-testid="toast"
    >
      <span className="mt-0.5 shrink-0" data-testid="toast-icon">
        {tone === 'earn' && (
          <span className="relative block">
            <SparkIcon className="h-5 w-5 motion-safe:animate-pop" />
            {points !== undefined && (
              <span className="absolute -top-1 left-1/2 -translate-x-1/2 text-xs font-bold text-toast-warn motion-safe:animate-float motion-reduce:hidden" aria-hidden="true">
                +{points}
              </span>
            )}
          </span>
        )}
        {tone === 'success' && <CheckCircle2 className="h-5 w-5 text-toast-accent" aria-hidden="true" />}
        {tone === 'info' && <Info className="h-5 w-5 text-toast-accent" aria-hidden="true" />}
        {(tone === 'warn' || tone === 'danger') && <TriangleAlert className="h-5 w-5 text-toast-warn" aria-hidden="true" />}
      </span>
      <div className="min-w-0">
        <p className={clsx('truncate whitespace-nowrap text-sm font-semibold leading-6', tone === 'earn' && 'text-toast-warn')} data-testid="toast-title">
          {title}
        </p>
        {body && <p className="mt-0.5 text-meta leading-snug text-toast-text/85">{body}</p>}
        {action && (
          <button
            type="button"
            onClick={() => {
              action.onClick()
              onDismiss?.()
            }}
            className="-ml-2.5 mt-0.5 inline-flex min-h-9 items-center rounded-full px-2.5 text-sm font-bold text-toast-accent hover:bg-toast-text/10"
            data-testid="toast-action"
          >
            {action.label}
          </button>
        )}
      </div>
      {onDismiss ? (
        <button type="button" onClick={onDismiss} className="-my-2 -mr-2 grid size-10 shrink-0 place-items-center rounded-full text-toast-text/85 hover:bg-toast-text/10" aria-label="Dismiss">
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      ) : (
        <span />
      )}
    </div>
  )
}

const ToastContext = createContext<(toast: ToastInput) => void>(() => {})

/** Shows a toast in the members area. Outside a ToastProvider it does nothing. */
export function useToast(): (toast: ToastInput) => void {
  return useContext(ToastContext)
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Array<ToastInput & { id: number }>>([])
  const next = useRef(0)
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>())
  const dismiss = useCallback((id: number) => setToasts((ts) => ts.filter((t) => t.id !== id)), [])
  const show = useCallback(
    (toast: ToastInput) => {
      const id = ++next.current
      setToasts((ts) => [...ts.slice(-2), { ...toast, id }])
      const timer = setTimeout(() => {
        timers.current.delete(timer)
        dismiss(id)
      }, toast.action ? 6000 : 4000)
      timers.current.add(timer)
    },
    [dismiss],
  )
  useEffect(() => {
    const all = timers.current
    return () => all.forEach(clearTimeout)
  }, [])
  return (
    <ToastContext.Provider value={show}>
      {children}
      <ToastRegion>
        {toasts.map(({ id, ...t }) => (
          <Toast key={id} {...t} onDismiss={() => dismiss(id)} />
        ))}
      </ToastRegion>
    </ToastContext.Provider>
  )
}
