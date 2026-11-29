import { Link } from 'react-router-dom'
import { ArrowRight, Check } from 'lucide-react'
import { SplitpostLogo } from '../../../logo/SplitpostLogo'
import { HOMEPAGE_COPY } from '../copy'
import { JOIN_PATH, waitlistCta } from '../../waitlist/status'
import { Eyebrow } from '../ui/Story'

const copy = HOMEPAGE_COPY.invitation
const pilot = HOMEPAGE_COPY.pilot

const focusRing = 'focus-visible:outline focus-visible:outline-3 focus-visible:outline-offset-4 focus-visible:outline-white'

/**
 * BE PART OF SOMETHING DIFFERENT (final website brief, Nov 29): the pilot
 * invitation and the primary call to action, then every pilot disclosure
 * (BRD-10) right under it, so the limits sit next to signup and are always
 * visible. The band is cut diagonally: the split, one last time.
 */
export function Invitation() {
  return (
    <section id="invitation" aria-labelledby="invitation-title" className="relative isolate scroll-mt-16 overflow-hidden bg-sp-primary text-white">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 -z-10 hidden h-[44rem] bg-[linear-gradient(118deg,transparent_0_72%,var(--color-sp-secondary)_72%_100%)] opacity-90 md:block"
      />
      <div className="mx-auto max-w-6xl px-4 pt-18 sm:px-6 sm:pt-24 lg:pt-28">
        <div className="min-w-0 max-w-3xl">
          <Eyebrow tone="dark">{copy.eyebrow}</Eyebrow>
          <h2
            id="invitation-title"
            className="mt-4 text-balance font-sp-display text-[clamp(2.3rem,7.6vw,4.6rem)] font-black leading-[0.97] tracking-[-0.02em] [font-stretch:108%]"
          >
            {copy.headline}
          </h2>
          <div data-testid="invitation-body" className="mt-6 max-w-xl space-y-3 text-[1.1rem] leading-relaxed text-sp-muted-on-dark sm:text-xl">
            <p>{copy.body[0]}</p>
            <p className="font-semibold text-white">{copy.body[1]}</p>
            <p>{copy.body[2]}</p>
          </div>
          <Link
            to={JOIN_PATH}
            className={`mt-8 inline-flex min-h-13 w-full items-center justify-center gap-2 rounded-full bg-sp-secondary px-8 text-base font-bold text-sp-ink transition-[background-color,transform] hover:bg-[#bde3db] active:scale-[0.98] motion-reduce:transition-none min-[420px]:w-auto ${focusRing}`}
          >
            {waitlistCta()} <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
          <p data-testid="invitation-tagline" className="mt-5 flex items-center gap-2.5 font-sp-display text-[1.1rem] font-extrabold text-sp-accent sm:text-[1.2rem]">
            <SplitpostLogo className="h-7 w-7 shrink-0" />
            {copy.tagline}
          </p>
          <p data-testid="invitation-disclosure" className="mt-4 max-w-xl text-sm leading-relaxed text-sp-muted-on-dark">
            {copy.disclosure}
          </p>
          {/* The founder sign-off, restored beneath the invitation with its approved wording. */}
          <div data-testid="founder-signoff" className="mt-8 flex items-center gap-3">
            <img
              src="/media/landing/founder.jpg"
              alt=""
              width={640}
              height={640}
              loading="lazy"
              decoding="async"
              className="h-10 w-10 rounded-full object-cover ring-2 ring-white/25"
            />
            <p className="text-sm font-semibold text-white">{copy.signOff}</p>
          </div>
        </div>

        {/* The pilot disclosures (BRD-10), word for word, as on /join. */}
        <div id="pilot" aria-labelledby="pilot-title" role="region" className="mt-14 scroll-mt-20 rounded-[28px] bg-white p-6 text-sp-ink sm:mt-16 sm:p-8">
          <h3 id="pilot-title" className="font-sp-display text-lg font-extrabold">
            {pilot.listTitle}
          </h3>
          <ul data-testid="pilot-details" className="mt-4 grid min-w-0 content-start gap-x-8 gap-y-3 sm:grid-cols-2">
            {pilot.details.map((d) => (
              <li key={d} className="flex gap-3 text-[0.96rem] leading-relaxed">
                <Check className="mt-1 h-4 w-4 shrink-0 text-sp-accent-text" aria-hidden="true" />
                <span>{d}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
      <p data-testid="people-note" className="mx-auto max-w-6xl px-4 py-8 text-[13px] leading-relaxed text-sp-muted-on-dark sm:px-6">
        {HOMEPAGE_COPY.peopleNote}
      </p>
    </section>
  )
}
