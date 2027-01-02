import { Link } from 'react-router-dom'
import { ArrowRight, Check } from 'lucide-react'
import { DISCOVER_PATH } from '../../../entry'
import { useMemberLinks } from '../../member-links'
import { HOMEPAGE_COPY } from '../copy'
import { JOIN_PATH, waitlistCta } from '../../waitlist/status'
import { Phone, SitePicture } from '../ui/SitePicture'

const copy = HOMEPAGE_COPY.hero

export const focusRing = 'focus-visible:outline focus-visible:outline-3 focus-visible:outline-offset-4 focus-visible:outline-sp-primary'

/**
 * HOOK (Jan 2, 2027): "You want to create full-time. But can you afford to?"
 * The picture is the app's reaction screen, the reaction on top and the
 * original underneath, with the credited original labelled.
 */
export function Hero() {
  const memberLinks = useMemberLinks()
  return (
    <section id="hero" aria-labelledby="hero-title" className="relative isolate overflow-hidden bg-[linear-gradient(180deg,#fff_0%,var(--color-lp-tint-cobalt)_100%)] text-lp-ink">
      <div aria-hidden="true" className="pointer-events-none absolute -right-20 top-10 -z-10 h-[26rem] w-[26rem] rounded-full bg-[radial-gradient(circle,rgb(255_194_51/0.33),transparent_70%)]" />
      <div aria-hidden="true" className="pointer-events-none absolute -bottom-32 right-[20rem] -z-10 hidden h-[22rem] w-[22rem] rounded-full bg-[radial-gradient(circle,rgb(255_107_74/0.2),transparent_70%)] lg:block" />
      {/* Phones: headline, then the split screen, then the words and buttons (founder decision, Dec 29),
          so the picture is on the first screen. Desktop: words on the left, the screen on the right. */}
      <div className="mx-auto grid max-w-6xl items-center gap-x-14 gap-y-8 px-5 pb-6 pt-10 sm:px-6 sm:pt-16 lg:grid-cols-[1.2fr_0.8fr] lg:grid-rows-[auto_auto] lg:gap-y-0 lg:pt-20">
        <div className="min-w-0 lg:col-start-1 lg:row-start-1 lg:self-end">
          <h1 id="hero-title" className="font-sp-display text-[clamp(2.2rem,4.1vw,3.4rem)] font-black uppercase leading-[1.02] tracking-[-0.01em] [font-stretch:115%]">
            <span data-testid="headline-line" className="block">
              {/* "full-time." never breaks at its hyphen. */}
              {copy.headlineLines[0].split(' ').slice(0, -1).join(' ')} <span className="whitespace-nowrap">{copy.headlineLines[0].split(' ').at(-1)}</span>
            </span>{' '}
            <span data-testid="headline-emphasis" className="block text-sp-primary">{copy.headlineLines[1]}</span>
          </h1>
        </div>
        <div data-testid="hero-scene" className="relative mx-auto w-full max-w-[230px] sm:max-w-[300px] lg:col-start-2 lg:row-span-2 lg:row-start-1">
          <Phone id="screenReaction" sizes="300px" eager />
          <CreditBadge />
          <p className="sr-only">{HOMEPAGE_COPY.how.screenLabel}</p>
        </div>
        <div className="min-w-0 lg:col-start-1 lg:row-start-2 lg:self-start">
          <div data-testid="hero-value" className="max-w-[34rem] space-y-3 text-[1.1rem] leading-relaxed text-lp-ink-2 sm:text-xl lg:mt-6">
            {copy.body.map((b) => (
              <p key={b}>{b}</p>
            ))}
            <p data-testid="hero-promise" className="font-bold text-lp-ink">
              {copy.promise}
            </p>
          </div>
          <div data-testid="hero-actions" className="mt-7 flex flex-col gap-3 min-[420px]:flex-row min-[420px]:flex-wrap">
            <Link
              to={JOIN_PATH}
              className={`inline-flex min-h-13 items-center justify-center gap-2 rounded-full bg-sp-primary px-7 text-base font-bold text-white transition-[background-color,transform] hover:bg-sp-primary-raised active:scale-[0.98] motion-reduce:transition-none ${focusRing}`}
            >
              {waitlistCta()} <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
            <Link
              to={DISCOVER_PATH}
              className={`inline-flex min-h-13 items-center justify-center rounded-full bg-white px-7 text-base font-semibold text-lp-ink ring-1 ring-lp-line transition-[box-shadow] hover:ring-lp-ink-2/40 motion-reduce:transition-none ${focusRing}`}
            >
              {copy.secondaryCta}
            </Link>
          </div>
          <p data-testid="hero-small-print" className="mt-4 text-sm leading-relaxed text-lp-ink-2">
            {copy.smallPrint}
          </p>
          {import.meta.env.MODE !== 'site' && memberLinks && (
            <p className="mt-2 text-sm text-lp-ink-2">
              Already invited?{' '}
              <Link to="/sign-in" className={`font-semibold text-sp-primary underline underline-offset-4 ${focusRing}`}>
                Sign in
              </Link>
            </p>
          )}
        </div>
      </div>
      <figure data-testid="hero-frustration" className="mx-auto mt-9 max-w-4xl px-5 sm:px-6">
        <SitePicture id="frustrated" sizes="(min-width: 960px) 896px, calc(100vw - 40px)" className="aspect-[16/9] rounded-[28px] sm:rounded-[36px]" />
      </figure>
      <div className="h-12" />
    </section>
  )
}

function CreditBadge() {
  return (
    <div data-testid="hero-badge-credit" className="absolute -left-6 bottom-28 z-10 flex max-w-[236px] items-center gap-3 rounded-[20px] bg-white py-2.5 pl-2.5 pr-4 shadow-[0_18px_36px_-20px_rgb(16_26_54/0.45)] motion-safe:animate-[lp-bob_6s_ease-in-out_infinite] min-[400px]:-left-12 min-[400px]:max-w-none sm:bottom-40">
      <span className="grid h-9 w-9 place-items-center rounded-full bg-sp-primary text-white">
        <Check className="h-4 w-4" aria-hidden="true" />
      </span>
      <span className="grid leading-tight">
        <span className="whitespace-nowrap text-[13.5px] font-extrabold text-lp-ink sm:text-[15px]">{copy.badge.title}</span>
        <span className="text-[11.5px] font-medium text-lp-ink-2 min-[400px]:whitespace-nowrap sm:text-[12.5px]">{copy.badge.body}</span>
      </span>
    </div>
  )
}
