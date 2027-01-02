import { ArrowRight, BookOpen, MessageSquareText, Scale, ShieldCheck, type LucideIcon } from 'lucide-react'
import { HOMEPAGE_COPY } from '../copy'
import { COMMUNITY_STANDARDS_URL } from '../../member-sign-in'
import { Eyebrow } from '../ui/Story'
import { focusRing } from './Hero'

const copy = HOMEPAGE_COPY.protection

const ICONS: Record<(typeof copy.commitments)[number]['id'], LucideIcon> = { rules: BookOpen, reasons: MessageSquareText, appeal: Scale, accountability: ShieldCheck }

/**
 * CREATOR PROTECTION (Jan 2, 2027): each commitment is something the app
 * already does (Community Standards, sections 5 to 7: notices with a reason,
 * one appeal per notice, and restoring what an overturned decision took away).
 */
export function Protection() {
  return (
    <section id="protection" aria-labelledby="protection-title" className="scroll-mt-16 bg-lp-tint-violet pt-10 text-lp-ink">
      <div className="mx-auto max-w-6xl px-5 sm:px-6">
        <div className="grid gap-10 lg:grid-cols-2 lg:gap-16">
          <div className="min-w-0">
            <Eyebrow className="bg-white">{copy.eyebrow}</Eyebrow>
            <h2 id="protection-title" className="mt-4 font-sp-display text-[clamp(1.55rem,4vw,2.8rem)] font-black uppercase leading-[1.04] [font-stretch:115%]">
              <span className="block">{copy.headlineLines[0]}</span> <span className="block text-sp-primary">{copy.headlineLines[1]}</span>
            </h2>
            <div data-testid="protection-body" className="mt-5 max-w-[52ch] space-y-3 text-lg leading-relaxed text-lp-ink-2">
              {copy.body.map((b) => (
                <p key={b}>{b}</p>
              ))}
            </div>
          </div>
          <ul className="grid content-center gap-4 sm:grid-cols-2">
            {copy.commitments.map((c) => {
              const Icon = ICONS[c.id]
              return (
                <li key={c.id} data-testid={`protection-${c.id}`} className="rounded-[26px] bg-white p-6 shadow-[0_24px_40px_-30px_rgb(16_26_54/0.45)]">
                  <Icon className="h-8 w-8 text-lp-violet-text" aria-hidden="true" />
                  <h3 className="mt-3 font-sp-display text-xl font-extrabold">{c.title}</h3>
                  <p className="mt-1.5 text-base leading-relaxed text-lp-ink-2">{c.body}</p>
                </li>
              )
            })}
          </ul>
        </div>
        <div className="mx-auto mt-14 max-w-3xl text-center">
          <p data-testid="protection-closing" className="font-sp-display text-[clamp(1.35rem,2.6vw,1.9rem)] font-extrabold leading-tight">
            {copy.closing}
          </p>
          <a href={COMMUNITY_STANDARDS_URL} className={`mt-6 inline-flex min-h-13 items-center justify-center gap-2 rounded-full bg-white px-7 text-base font-bold text-sp-primary ring-1 ring-lp-line hover:ring-lp-ink-2/40 ${focusRing}`}>
            {copy.cta} <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </a>
        </div>
      </div>
      <div className="h-16" />
    </section>
  )
}
