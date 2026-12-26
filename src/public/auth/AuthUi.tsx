import clsx from 'clsx'
import { useEffect, useRef, useState, type InputHTMLAttributes, type ReactNode } from 'react'
import { Link, Navigate, useLocation } from 'react-router-dom'
import { Loader2 } from 'lucide-react'
import { SplitpostLogo } from '../../logo/SplitpostLogo'
import { useAuth } from '../../auth/AuthProvider'
import { authV8On, useInAuthV8Frame } from './authV8'
import { AuthV8Frame, AuthV8Welcome } from './AuthV8Frame'

/**
 * The approved preview's Join screen (.auth): no card and no site header or
 * footer, straight on ivory. 24px 22px, an 18px stack, at most 440px and
 * centred; the 44px logo, the title (Archivo 800, 30px, line height 1.05),
 * the lede (14px, muted), then the page's own content.
 */
export function AuthCard({ title, intro, children, labelledBy = 'auth-title' }: { title: string; intro?: ReactNode; children: ReactNode; labelledBy?: string }) {
  const inFrame = useInAuthV8Frame()
  // v8.3 (authV8.ts): a rounded card on the mesh or navy, an Archivo capitals title; the logo is on the brand panel.
  // Outside the account screens' layout (the setup screens in the members area) the card brings its own frame.
  if (!inFrame && authV8On())
    return (
      <AuthV8Frame compact>
        <AuthCard title={title} intro={intro} labelledBy={labelledBy}>
          {children}
        </AuthCard>
      </AuthV8Frame>
    )
  if (inFrame)
    return (
      <section aria-labelledby={labelledBy} data-testid="auth-screen" data-look="v8" className="av8-sheet">
        <div>
          <h1 id={labelledBy} className="av8-title">
            {title}
          </h1>
          {intro && <div className="av8-intro">{intro}</div>}
        </div>
        <div>{children}</div>
      </section>
    )
  return (
    <section aria-labelledby={labelledBy} data-testid="auth-screen" className="mx-auto grid w-full max-w-[440px] content-start gap-[18px] px-[22px] py-6">
      <div className="flex items-center gap-2">
        <SplitpostLogo className="size-11" />
      </div>
      <div>
        <h1 id={labelledBy} className="font-display text-[30px] font-extrabold leading-[1.05] tracking-[-0.01em] text-ink-900">
          {title}
        </h1>
        {intro && <div className="mt-1.5 space-y-2 text-sm leading-[1.5] text-muted">{intro}</div>}
      </div>
      <div>{children}</div>
    </section>
  )
}

/** The preview's .field input: white, a 1px #D6CFC1 edge, radius 14, 13px 14px, 16px text, at least 50px. */
const inputClass =
  'block min-h-[50px] w-full rounded-[14px] border border-field-edge bg-white px-3.5 py-[13px] text-base leading-[1.5] text-ink-900 outline-none transition placeholder:text-ink-400 focus:border-brand-500 focus:ring-2 focus:ring-brand-200'

/** The preview's .field: the label (13px at 650), 6px, the input; a 12px muted hint. */
const fieldClass = 'grid gap-1.5'
const labelClass = 'block text-meta font-[650] leading-[1.5] text-ink-900'
const hintClass = 'text-xs leading-[1.5] text-muted'

export function Field({ label, id, hint, ...input }: { label: string; id: string; hint?: string } & InputHTMLAttributes<HTMLInputElement>) {
  return (
    <div className={fieldClass}>
      <label htmlFor={id} className={labelClass}>
        {label}
      </label>
      <input
        id={id}
        name={id}
        {...input}
        aria-describedby={hint ? `${id}-hint` : undefined}
        className={inputClass}
      />
      {hint && (
        <p id={`${id}-hint`} className={hintClass}>
          {hint}
        </p>
      )}
    </div>
  )
}

// The preview's eye icons, path for path.
const eyeSvg = { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', className: 'size-[18px]', 'aria-hidden': true } as const
function EyeIcon() {
  return (
    <svg {...eyeSvg}>
      <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  )
}
function EyeOffIcon() {
  return (
    <svg {...eyeSvg}>
      <path d="M3 3l18 18" />
      <path d="M10.6 5.1A10.7 10.7 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3 3.9M6.6 6.6A17.6 17.6 0 0 0 2 12s3.5 7 10 7a10 10 0 0 0 5.4-1.6" />
      <path d="M9.9 9.9a3 3 0 0 0 4.2 4.2" />
    </svg>
  )
}

/**
 * A password input with a show/hide button inside it (SP-UX-001 UX-14). The
 * button is a toggle (aria-pressed) named "Show password" or "Hide password",
 * type="button" so it never submits, with a 44px target. Showing only
 * changes the input's type: the value, name and autoComplete stay, so
 * password managers and autofill keep working. Hidden by default, and hidden
 * again whenever its form is submitted.
 */
export function PasswordField({
  label,
  id,
  hint,
  autoComplete,
  ...input
}: { label: string; id: string; hint?: string; autoComplete: 'current-password' | 'new-password' } & Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'autoComplete'>) {
  const [shown, setShown] = useState(false)
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => {
    const form = ref.current?.form
    if (!form) return
    const hide = () => setShown(false)
    form.addEventListener('submit', hide)
    return () => form.removeEventListener('submit', hide)
  }, [])
  return (
    <div className={fieldClass}>
      <label htmlFor={id} className={labelClass}>
        {label}
      </label>
      <div className="relative">
        <input
          ref={ref}
          id={id}
          name={id}
          {...input}
          type={shown ? 'text' : 'password'}
          autoComplete={autoComplete}
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          aria-describedby={hint ? `${id}-hint` : undefined}
          className={clsx(inputClass, 'pr-[76px]')}
          data-testid={`${id}-input`}
        />
        <button
          type="button"
          aria-pressed={shown}
          aria-label={shown ? 'Hide password' : 'Show password'}
          aria-controls={id}
          onClick={() => setShown((s) => !s)}
          className="absolute right-1.5 top-1/2 inline-flex min-h-10 -translate-y-1/2 items-center gap-[5px] rounded-[10px] px-2.5 py-2 text-meta font-bold leading-[1.5] text-brand-600 transition-colors duration-150 ease-out hover:bg-brand-50"
          data-testid={`${id}-toggle`}
        >
          {shown ? <EyeOffIcon /> : <EyeIcon />}
          <span aria-hidden="true">{shown ? 'Hide' : 'Show'}</span>
        </button>
      </div>
      {hint && (
        <p id={`${id}-hint`} className={hintClass}>
          {hint}
        </p>
      )}
    </div>
  )
}

/** Error or confirmation message, announced to screen readers. */
export function Message({ tone, children }: { tone: 'error' | 'info' | 'success'; children: ReactNode }) {
  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className={clsx(
        'rounded-2xl px-4 py-3 text-sm leading-relaxed',
        tone === 'error' && 'bg-danger-tint text-danger ring-1 ring-danger/30',
        tone === 'info' && 'bg-ink-100/70 text-ink-700',
        tone === 'success' && 'bg-brand-50 text-brand-800 ring-1 ring-brand-100',
      )}
    >
      {children}
    </div>
  )
}

export function Spinner({ label }: { label: string }) {
  return (
    <div role="status" className="flex items-center gap-2 text-ink-600">
      <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
      <span>{label}</span>
    </div>
  )
}

export function Unavailable() {
  return (
    <AuthCard
      title="Sign-in isn't available here"
      intro={<p>This version of the site isn't connected to Splitpost accounts. If you were invited, use the link in your invitation email.</p>}
    >
      <Link to="/" className="font-semibold text-brand-700 underline underline-offset-2">
        Back to Splitpost
      </Link>
    </AuthCard>
  )
}

// UX-39: a sign-out the member chose. Supabase reports it before signOut()
// returns, so the page they were on may be gone by then: RequireAuth takes
// them to sign in with the confirmation, not back to that page afterwards.
let chosenSignOutAt = 0
export function noteChosenSignOut(on = true) {
  chosenSignOutAt = on ? Date.now() : 0
}
export const chosenSignOutPending = () => Date.now() - chosenSignOutAt < 15_000

/** Pages for signed-in members only. Others are sent to sign in, then back. */
export function RequireAuth({ children }: { children: ReactNode }) {
  const { status } = useAuth()
  const location = useLocation()
  if (status === 'signed-out' && chosenSignOutPending()) return <Navigate to="/sign-in" replace state={{ signedOut: true }} />
  if (status === 'unavailable') return <Unavailable />
  if (status === 'loading')
    return (
      <div className="px-4 py-20">
        <div className="mx-auto max-w-md">
          <Spinner label="Checking your sign-in…" />
        </div>
      </div>
    )
  if (status === 'signed-out') {
    // v8.3 (founder-approved Dec 26): the members area's front door shows Welcome (Create account, Sign in) while the
    // v8 look shows; any deeper link still goes to Sign in and comes back. Classic: Sign in, as before.
    if (/^\/app\/?$/.test(location.pathname) && !location.search && authV8On()) return <AuthV8Welcome />
    const next = encodeURIComponent(location.pathname + location.search)
    return <Navigate to={`/sign-in?next=${next}`} replace />
  }
  return <>{children}</>
}
