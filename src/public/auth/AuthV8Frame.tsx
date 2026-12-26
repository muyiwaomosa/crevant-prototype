import type { ReactNode } from 'react'
import { SplitpostLogo } from '../../logo/SplitpostLogo'
import { Link } from 'react-router-dom'
import { HERO_POST, PHOTOS } from '../landing/photos'
import { PUBLIC_SITE_URL, onMemberAppHost } from '../member-host'
import { JOIN_PATH } from '../waitlist/status'
import { AuthV8FrameContext, useAuthV8Dark } from './authV8'
import './authV8.css'

/** The promise, word for word as Sign in has said it since SP-PRODUCT-004 (founder decision, Dec 15). */
export const AUTH_V8_HEADLINE = ["Don't just post.", 'Get your split.'] as const
export const AUTH_V8_PROMISE = 'Create what you love. Connect with people who value it. Be rewarded for the connections you build.'

/**
 * The Welcome wording of the founder's concept board, chosen by the founder on Dec 26 by preferring the board. The
 * line under the buttons is the board's own; Sign in keeps the approved pilot disclosure word for word.
 */
export const WELCOME_HEADLINE = ['Post.', 'React.', 'Split 50/50.'] as const
export const WELCOME_SUB = 'Share what you love, react to what moves you, and split the points with the creator who inspired you.'
export const WELCOME_NOTE = 'Simulated points during the pilot. No cash value.'
/** The founder's line under Create account (Dec 26): registration still needs an invitation or referral link. */
export const WELCOME_INVITE = ['Have an invitation? Create account. No invitation?', 'Join the waitlist'] as const
export const AUTH_V8_TILE_WORDS = ['Split 50/50', 'React'] as const

/**
 * The collage of the founder's concept board ("Everything else", Welcome; the spec since Dec 26): a grid of large
 * photo tiles in thick rounded colour frames, three across a phone and rotated about -12 degrees, bleeding off the
 * top and both sides, with the "Split 50/50" (saffron) and "React" (cobalt) word tiles inside it at the same size.
 * Decorative only (aria-hidden, empty alt). The photographs are the landing page's licensed, verified stock photos
 * (src/public/landing/photos.ts, the asset register), the most relatable first: models, never members, never named.
 * The tour's fictional people stay inside the tour (src/data/seed.test.ts).
 */
const src = (p: { base: string; widths: readonly number[] }) => `${p.base}-${p.widths[0]}.webp`
const PHOTO_ORDER = [
  src(PHOTOS.creatorEditing), // a creator at her desk
  src(HERO_POST.media), // baking bread
  src(PHOTOS.communityTable), // friends laughing at a long table
  src(PHOTOS.useCaseBusiness), // filming on a phone
  src(PHOTOS.supporterPhone), // smiling at her phone
  src(PHOTOS.useCaseFaith), // friends reading on the grass
  src(PHOTOS.useCaseGrowth), // leading a small workshop
]
const TONES = ['violet', 'coral', 'seafoam', 'saffron', 'cobalt'] as const
type Tile = { tone: string; photo?: string; word?: string }
/** Four columns by four rows (the outer ones bleed off the edges); the word tiles sit in the middle band. */
const WORD_AT: Record<number, Tile> = {
  6: { tone: 'saffron', word: AUTH_V8_TILE_WORDS[0] },
  9: { tone: 'cobalt', word: AUTH_V8_TILE_WORDS[1] },
}
const TILES: Tile[] = Array.from({ length: 16 }, (_, i) => {
  if (WORD_AT[i]) return WORD_AT[i]
  const n = i - Object.keys(WORD_AT).filter((k) => Number(k) < i).length
  return { tone: TONES[n % TONES.length], photo: PHOTO_ORDER[(n * 3) % PHOTO_ORDER.length] }
})

/** `band`: the header above a phone page (shorter) and the left half on desktop; `hero`: Welcome and the welcome screens. */
export function AuthV8Collage({ variant }: { variant: 'band' | 'hero' }) {
  return (
    <div className="av8-collage" data-variant={variant} aria-hidden="true">
      <div className="av8-grid">
        {TILES.map((t, i) => (
          <div key={i} className="av8-tile" data-tone={t.tone} data-word={t.word ? '' : undefined}>
            {t.photo ? <img src={t.photo} alt="" loading="lazy" decoding="async" draggable={false} /> : <span>{t.word}</span>}
          </div>
        ))}
      </div>
    </div>
  )
}

export function AuthV8Wordmark() {
  return (
    <div className="av8-brand-top">
      <SplitpostLogo className="av8-logo" />
      <span className="av8-wordmark" aria-hidden="true">
        splitpost
      </span>
    </div>
  )
}

function WelcomeHeadline() {
  return (
    <h1 className="av8-headline" data-testid="welcome-headline">
      <span>{WELCOME_HEADLINE[0]}</span> <span>{WELCOME_HEADLINE[1]}</span> <span className="av8-headline-2">{WELCOME_HEADLINE[2]}</span>
    </h1>
  )
}

/** Sign in's own promise (its test id since SP-PRODUCT-004), under the logo. */
function BrandPromise() {
  return (
    <div className="av8-promise">
      <p className="av8-headline" data-testid="signin-headline">
        <span>{AUTH_V8_HEADLINE[0]}</span>
        <span className="av8-headline-2">{AUTH_V8_HEADLINE[1]}</span>
      </p>
      <p className="av8-promise-text">{AUTH_V8_PROMISE}</p>
    </div>
  )
}

/**
 * The v8 frame of the account and setup screens (v8.3), after the founder's concept board: the light mesh ground or
 * the dark navy skin.
 *   Phones (stacked): the collage strip bleeding off both edges, the logo and wordmark, then the page straight on the
 *     ground. `promise` (Sign in) adds "Don't just post. Get your split." and its line under the logo; `compact` (the
 *     setup screens inside the members area) keeps only the logo.
 *   From 1024px (split): the collage fills the left half; the logo (and Sign in's promise) and the page, on a card,
 *     sit on the right.
 * `links` are the quiet links under the page; `asMain` makes the page the main landmark (the account screens' layout).
 */
export function AuthV8Frame({
  children,
  links,
  compact = false,
  promise = false,
  asMain = false,
}: {
  children: ReactNode
  links?: ReactNode
  compact?: boolean
  promise?: boolean
  asMain?: boolean
}) {
  const dark = useAuthV8Dark()
  return (
    <AuthV8FrameContext.Provider value>
      <div className="av8" data-auth-v8="" data-skin={dark ? 'dark' : 'light'} data-promise={promise || undefined} data-compact={compact || undefined} data-testid="auth-v8">
        <div className="av8-brand" data-testid="auth-v8-brand">
          <div className="av8-band">
            <AuthV8Collage variant="band" />
          </div>
          <AuthV8Wordmark />
          {promise && <BrandPromise />}
        </div>
        <div className="av8-main">
          {asMain ? (
            <main id="main" className="av8-page">
              {children}
            </main>
          ) : (
            <div className="av8-page">{children}</div>
          )}
          {links && (
            <nav aria-label="More" data-testid="auth-links" className="av8-links">
              {links}
            </nav>
          )}
        </div>
      </div>
    </AuthV8FrameContext.Provider>
  )
}

/**
 * Welcome (the concept board's first screen, founder-chosen Dec 26): the large collage, the logo, "Post. React. Split
 * 50/50.", its line, Create account (registration, which still needs an invitation or referral link) and Sign in, and
 * the board's note. Approved by the founder (Dec 26): what a signed-out visitor sees at /app (and so at the member
 * app address's root), in place of the redirect to Sign in, while the v8 look shows (authV8On). Deep links still go to
 * Sign in and come back (RequireAuth).
 */
export function AuthV8Welcome() {
  const dark = useAuthV8Dark()
  return (
    <div className="av8 av8-welcome" data-auth-v8="" data-skin={dark ? 'dark' : 'light'} data-testid="auth-v8-welcome">
      <div className="av8-welcome-art">
        <AuthV8Collage variant="hero" />
      </div>
      <main id="main" className="av8-welcome-body">
        <AuthV8Wordmark />
        <WelcomeHeadline />
        <p className="av8-welcome-sub">{WELCOME_SUB}</p>
        <div className="av8-welcome-actions">
          <Link to="/register" className="av8-pill" data-tone="solid">
            Create account
          </Link>
          <p className="av8-welcome-invite" data-testid="welcome-invite">
            {WELCOME_INVITE[0]}{' '}
            {/* The waitlist as Sign in links it: on the public site, from the member app address. */}
            {onMemberAppHost() ? <a href={`${PUBLIC_SITE_URL}${JOIN_PATH}`}>{WELCOME_INVITE[1]}</a> : <Link to={JOIN_PATH}>{WELCOME_INVITE[1]}</Link>}
          </p>
          <Link to="/sign-in" className="av8-pill" data-tone="soft">
            Sign in
          </Link>
        </div>
        <p className="av8-welcome-note">{WELCOME_NOTE}</p>
      </main>
    </div>
  )
}
