import { HOMEPAGE_COPY } from '../copy'
import { Phone } from '../ui/SitePicture'
import { Bridge, Eyebrow } from '../ui/Story'

const copy = HOMEPAGE_COPY.how

/**
 * HOW (Dec 29 rebuild): four steps, each explained first and then shown
 * (founder, Dec 31) on a real screen of the Splitpost app with illustrative sample people and data (labelled so).
 * Home is described as it is built: the people you follow, newest first,
 * no engagement ranking, Clique on top; never as guaranteed reach.
 */
export function How() {
  return (
    <section id="how" aria-labelledby="how-title" className="scroll-mt-16 bg-white pt-10 text-lp-ink">
      <div className="mx-auto max-w-6xl px-5 sm:px-6">
        <Eyebrow>{copy.eyebrow}</Eyebrow>
        <h2 id="how-title" className="mt-4 font-sp-display text-[clamp(1.55rem,4.6vw,3.4rem)] font-black uppercase leading-[1.02] [font-stretch:115%]">
          {copy.headline}
        </h2>
        <ol className="mt-11 grid gap-10 sm:grid-cols-2 lg:grid-cols-4 lg:gap-6">
          {copy.steps.map((s) => (
            <li key={s.id} id={`how-${s.id}`} data-testid={`how-step-${s.id}`} className="flex min-w-0 flex-col">
              <span aria-hidden="true" className="inline-grid h-9 w-9 place-items-center rounded-full bg-sp-primary font-extrabold text-white">
                {s.number}
              </span>
              <h3 className="mt-3 font-sp-display text-xl font-extrabold">{s.title}</h3>
              <p className="mt-2 text-[15px] leading-relaxed text-lp-ink-2">{s.body}</p>
              <div className="mt-auto pt-6">
                <Phone id={s.picture} sizes="(min-width: 1024px) 260px, (min-width: 640px) 45vw, 260px" className="max-w-[260px] rounded-[30px] p-1.5" />
              </div>
            </li>
          ))}
        </ol>
        <p data-testid="how-screen-label" className="mt-8 text-[13px] text-lp-ink-2">
          {copy.screenLabel}
        </p>
        <p data-testid="how-reach" className="mt-2 max-w-[70ch] text-[13px] text-lp-ink-2">
          {copy.reach}
        </p>
      </div>
      <Bridge line={HOMEPAGE_COPY.bridges.how.line} />
      <div className="h-10" />
    </section>
  )
}
