import { Link } from 'react-router-dom'
import { ArrowRight, Check } from 'lucide-react'
import { HOMEPAGE_COPY } from '../copy'
import { JOIN_PATH, waitlistCta } from '../../waitlist/status'
import { focusRing } from './Hero'

const copy = HOMEPAGE_COPY.invitation
const pilot = HOMEPAGE_COPY.pilot

/**
 * The invitation (Jan 2, 2027): what would you create, the one call to
 * action, then every pilot disclosure (BRD-10) right under it, so the limits
 * sit next to signup and are always visible.
 */
export function Invitation() {
  return (
    <section id="invitation" aria-labelledby="invitation-title" className="relative isolate scroll-mt-16 bg-lp-tint-sea pt-12 text-lp-ink">
      <div className="mx-auto max-w-6xl px-5 text-center sm:px-6">
        <h2 id="invitation-title" className="mx-auto max-w-[20ch] font-sp-display text-[clamp(1.55rem,4.6vw,3.4rem)] font-black uppercase leading-[1.02] [font-stretch:115%]">
          {copy.headline}
        </h2>
        <ul data-testid="invitation-ideas" className="mx-auto mt-6 grid max-w-2xl gap-2 font-sp-display text-xl font-extrabold leading-snug text-sp-primary">
          {copy.ideas.map((i) => (
            <li key={i}>{i}</li>
          ))}
        </ul>
        <div data-testid="invitation-body" className="mx-auto mt-5 max-w-xl space-y-2 text-lg leading-relaxed text-lp-ink-2">
          {copy.body.map((b) => (
            <p key={b}>{b}</p>
          ))}
        </div>
        <Link
          to={JOIN_PATH}
          className={`mt-7 inline-flex min-h-13 w-full items-center justify-center gap-2 rounded-full bg-sp-primary px-8 text-base font-bold text-white transition-[background-color,transform] hover:bg-sp-primary-raised active:scale-[0.98] motion-reduce:transition-none min-[420px]:w-auto ${focusRing}`}
        >
          {waitlistCta()} <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </Link>
        <p data-testid="invitation-first" className="mt-4 font-semibold">
          {copy.first}
        </p>
        <p data-testid="invitation-disclosure" className="mx-auto mt-2 max-w-xl text-sm leading-relaxed text-lp-ink-2">
          {copy.disclosure}
        </p>
        {/* The founder sign-off, beneath the invitation. */}
        <div data-testid="founder-signoff" className="mt-7 flex items-center justify-center gap-3">
          <img src="/media/landing/founder.jpg" alt="" width={640} height={640} loading="lazy" decoding="async" className="h-10 w-10 rounded-full object-cover ring-2 ring-white" />
          <p className="text-sm font-semibold">{copy.signOff}</p>
        </div>

        {/* The pilot disclosures (BRD-10), word for word, as on /join. */}
        <div id="pilot" aria-labelledby="pilot-title" role="region" className="mx-auto mt-12 max-w-4xl scroll-mt-20 rounded-[28px] bg-white p-6 text-left sm:p-8">
          <h3 id="pilot-title" className="font-sp-display text-lg font-extrabold">
            {pilot.listTitle}
          </h3>
          <ul data-testid="pilot-details" className="mt-4 grid min-w-0 content-start gap-x-8 gap-y-3 sm:grid-cols-2">
            {pilot.details.map((d) => (
              <li key={d} className="flex gap-3 text-[0.96rem] leading-relaxed">
                <Check className="mt-1 h-4 w-4 shrink-0 text-sp-primary" aria-hidden="true" />
                <span>{d}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
      <p data-testid="people-note" className="mx-auto max-w-6xl px-5 py-8 text-[13px] leading-relaxed text-lp-ink-2 sm:px-6">
        {HOMEPAGE_COPY.peopleNote}
      </p>
    </section>
  )
}
