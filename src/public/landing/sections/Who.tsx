import { SplitpostLogo } from '../../../logo/SplitpostLogo'
import { HOMEPAGE_COPY } from '../copy'
import { WHO_PHOTO } from '../photos'
import { Photo } from '../ui/Photo'
import { Eyebrow } from '../ui/Story'

const copy = HOMEPAGE_COPY.who

/**
 * WHO WE'RE BUILDING FOR (final website brief, Nov 29): one unified
 * audience, replacing the separate creator and supporter cards. The six pain
 * points are experiences the same person can relate to at different points
 * in their journey, so they read as one numbered story (a list with rules
 * between the items), not a feature grid. One photo of an everyday moment
 * carries the empathy; the closing statement turns towards Splitpost.
 */
export function Who() {
  return (
    <section id="who" aria-labelledby="who-title" className="scroll-mt-16 bg-white text-sp-ink">
      <div className="mx-auto max-w-6xl px-4 pb-18 pt-20 sm:px-6 sm:pb-24 sm:pt-24 lg:pb-28 lg:pt-28">
        <div className="grid grid-cols-1 gap-10 lg:grid-cols-[0.85fr_1.15fr] lg:gap-16">
          <div className="min-w-0 lg:pt-6">
            <Eyebrow>{copy.eyebrow}</Eyebrow>
            <h2 id="who-title" className="mt-4 text-balance font-sp-display text-[clamp(2.1rem,6.4vw,3.6rem)] font-black leading-[1] lg:text-[3.1rem] tracking-[-0.02em] [font-stretch:106%]">
              {copy.headline}
            </h2>
            <p data-testid="who-intro" className="mt-5 max-w-xl text-[1.08rem] leading-relaxed text-sp-muted sm:text-lg">
              {copy.intro}
            </p>
            <figure className="m-0 mt-8 overflow-hidden rounded-[26px] shadow-[0_30px_60px_-38px_rgb(0_0_0/0.5)]">
              <Photo id={WHO_PHOTO} sizes="(min-width: 1024px) 440px, min(100vw - 2rem, 640px)" className="aspect-[16/10] object-[50%_30%] lg:aspect-[4/3]" />
            </figure>
          </div>
          <ol data-testid="who-pain-points" className="min-w-0 divide-y divide-sp-ink/10 border-y border-sp-ink/10">
            {copy.painPoints.map((p, i) => (
              <li key={p.id} data-testid={`who-${p.id}`} className="grid grid-cols-[2.25rem_1fr] gap-x-3 py-6 sm:grid-cols-[3rem_1fr] sm:py-7">
                <span aria-hidden="true" className="pt-1 font-sp-display text-[15px] font-black tabular-nums text-sp-accent-text">
                  {String(i + 1).padStart(2, '0')}
                </span>
                <div className="min-w-0">
                  <h3 className="text-balance font-sp-display text-[1.28rem] font-extrabold leading-snug sm:text-[1.45rem]">{p.title}</h3>
                  <p className="mt-2 max-w-xl text-[1.02rem] leading-relaxed text-sp-muted">{p.body}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>
        <div data-testid="who-closing" className="mt-14 max-w-4xl sm:mt-18">
          <p className="text-balance font-sp-display text-[clamp(1.6rem,4.6vw,2.6rem)] font-black leading-[1.08] tracking-[-0.01em]">{copy.closing[0]}</p>
          <p className="mt-4 flex items-center gap-3 font-sp-display text-[clamp(1.2rem,3.4vw,1.6rem)] font-extrabold text-sp-link">
            <SplitpostLogo className="h-9 w-9 shrink-0" />
            {copy.closing[1]}
          </p>
        </div>
      </div>
    </section>
  )
}
