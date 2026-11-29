import { HeartHandshake, Sparkles, Sprout, Users } from 'lucide-react'
import { HOMEPAGE_COPY } from '../copy'
import { Photo } from '../ui/Photo'
import { Eyebrow } from '../ui/Story'

const copy = HOMEPAGE_COPY.where
const ICONS = [Users, Sprout, Sparkles, HeartHandshake]

/**
 * A BETTER FUTURE, the WHERE of the story (final website brief, Nov 29): the
 * transformation, after WHO's frustrations. Lighter and warmer than WHO (the
 * seafoam tint and a community photo), the four aspirations on one rising
 * path rather than in cards, and the closing statement given room. The
 * earlier approved vision disclosure stays beside it: these are aspirations,
 * not guaranteed financial or business outcomes.
 */
export function Where() {
  return (
    <section id="where" aria-labelledby="where-title" className="scroll-mt-16 overflow-hidden bg-sp-secondary-tint text-sp-ink">
      <div className="mx-auto max-w-6xl px-4 pb-18 pt-20 sm:px-6 sm:pb-24 sm:pt-24 lg:pb-28 lg:pt-28">
        <div className="grid grid-cols-1 gap-10 lg:grid-cols-[1.1fr_0.9fr] lg:items-center lg:gap-16">
          <div className="min-w-0">
            <Eyebrow>{copy.eyebrow}</Eyebrow>
            <h2 id="where-title" className="mt-4 text-balance font-sp-display text-[clamp(2.1rem,6.4vw,3.8rem)] font-black leading-[1] tracking-[-0.02em] [font-stretch:106%]">
              {copy.headline}
            </h2>
            <p data-testid="where-intro" className="mt-5 max-w-xl text-[1.1rem] leading-relaxed sm:text-xl">
              {copy.intro}
            </p>
          </div>
          <figure className="m-0 w-full max-w-[30rem] justify-self-center overflow-hidden rounded-[28px] shadow-[0_30px_60px_-34px_rgb(0_0_0/0.45)] lg:justify-self-end">
            <Photo id="communityTable" sizes="(min-width: 1024px) 480px, min(100vw - 2rem, 480px)" className="aspect-[16/10] lg:aspect-[4/3]" />
          </figure>
        </div>

        <ol data-testid="where-aspirations" className="relative mt-14 grid grid-cols-1 gap-x-14 gap-y-8 sm:mt-16 md:grid-cols-2">
          {copy.aspirations.map((a, i) => {
            const Icon = ICONS[i]
            return (
              <li key={a.id} data-testid={`where-${a.id}`} className="flex min-w-0 gap-4">
                <span aria-hidden="true" className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-sp-primary text-white shadow-[0_10px_22px_-12px_rgb(31_61_180/0.8)]">
                  <Icon className="h-6 w-6" />
                </span>
                <div className="min-w-0 border-l-2 border-sp-accent/70 pl-4">
                  <h3 className="text-balance font-sp-display text-[1.3rem] font-extrabold leading-snug sm:text-[1.4rem]">{a.title}</h3>
                  <p className="mt-1.5 text-[1.02rem] leading-relaxed text-sp-ink/80">{a.body}</p>
                </div>
              </li>
            )
          })}
        </ol>

        <div data-testid="where-closing" className="mt-14 rounded-[28px] bg-white px-6 py-8 ring-1 ring-sp-ink/8 sm:mt-18 sm:px-10 sm:py-10">
          <p className="text-balance font-sp-display text-[clamp(1.5rem,4.4vw,2.4rem)] font-black leading-[1.08] tracking-[-0.01em]">{copy.closing[0]}</p>
          <p className="mt-4 max-w-3xl text-[1.08rem] leading-relaxed sm:text-lg">{copy.closing[1]}</p>
          <p className="mt-3 font-sp-display text-[1.2rem] font-extrabold text-sp-link sm:text-[1.35rem]">{copy.closing[2]}</p>
          <p data-testid="where-disclosure" className="mt-6 flex items-center gap-3 text-[14px] font-semibold leading-snug text-sp-muted">
            <span aria-hidden="true" className="h-2 w-6 shrink-0 rounded-full bg-sp-accent" />
            {copy.disclosure}
          </p>
        </div>
      </div>
    </section>
  )
}
