import { HOMEPAGE_COPY } from '../copy'
import { USE_CASE_PHOTOS } from '../photos'
import { Photo } from '../ui/Photo'

const copy = HOMEPAGE_COPY.useCases

/**
 * Practical use cases, BR-004 (final website brief, Nov 29): one
 * illustrative example per launch category, each led by an authentic photo
 * of people sharing knowledge, creating, learning or gathering. Photos show
 * models (the page says so), never members, testimonials or outcomes. On
 * phones the photos are wide and short so the three examples stay quick to
 * scan; from md up they stand side by side, tall, like an editorial spread.
 */
export function UseCases() {
  return (
    <section id="use-cases" aria-labelledby="use-cases-title" className="scroll-mt-16 bg-white text-sp-ink">
      <div className="mx-auto max-w-6xl px-4 pb-18 pt-20 sm:px-6 sm:pb-24 sm:pt-24 lg:pb-28 lg:pt-28">
        <div className="max-w-3xl">
          <h2 id="use-cases-title" className="text-balance font-sp-display text-[clamp(2.1rem,6.4vw,3.6rem)] font-black leading-[1] tracking-[-0.02em] [font-stretch:106%]">
            {copy.headline}
          </h2>
          <p data-testid="use-cases-intro" className="mt-5 text-[1.08rem] leading-relaxed text-sp-muted sm:text-lg">
            {copy.intro}
          </p>
        </div>
        <ul data-testid="use-cases" className="mt-12 grid grid-cols-1 gap-10 md:grid-cols-3 md:gap-6 lg:gap-8">
          {copy.cases.map((c, i) => (
            <li key={c.id} data-testid={`use-case-${c.id}`} data-category={c.category} className={i === 1 ? 'min-w-0 md:mt-10' : 'min-w-0'}>
              <figure className="m-0 overflow-hidden rounded-[24px] bg-sp-bg">
                <Photo id={USE_CASE_PHOTOS[c.id]} sizes="(min-width: 768px) 360px, min(100vw - 2rem, 640px)" className="aspect-[16/10] md:aspect-[4/5]" />
              </figure>
              <h3 className="mt-5 font-sp-display text-[13px] font-extrabold uppercase tracking-[0.16em] text-sp-link">{c.category}</h3>
              <p className="mt-2 text-[1.06rem] leading-relaxed">{c.body}</p>
            </li>
          ))}
        </ul>
        <div data-testid="use-cases-closing" className="mt-14 border-t border-sp-ink/10 pt-8 sm:mt-16">
          <p className="text-balance font-sp-display text-[clamp(1.35rem,3.8vw,2rem)] font-extrabold leading-tight">{copy.closing[0]}</p>
          <p className="mt-2 text-[1.08rem] leading-relaxed text-sp-muted sm:text-lg">{copy.closing[1]}</p>
        </div>
      </div>
    </section>
  )
}
