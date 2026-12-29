import { HOMEPAGE_COPY } from '../copy'
import { SplitCoin } from '../ui/Illustrations'
import { SitePicture } from '../ui/SitePicture'
import { Bridge, Eyebrow } from '../ui/Story'

const copy = HOMEPAGE_COPY.where

/**
 * WHERE (Dec 29 rebuild): "Create with a plan, not a guess." Three
 * promises, then the 50:50 vision (founder decision Dec 29: creators and
 * Splitpost split 50:50, replacing the provisional allocation as the public
 * long-term vision), always described as a plan, with the pilot disclosure
 * right under it.
 */
export function Where() {
  return (
    <section id="where" aria-labelledby="where-title" className="bg-lp-ink pt-12 text-white">
      <div className="mx-auto max-w-6xl px-5 sm:px-6">
        <Eyebrow tone="dark">{copy.eyebrow}</Eyebrow>
        <h2 id="where-title" className="mt-4 max-w-[18ch] font-sp-display text-[clamp(1.55rem,4.6vw,3.4rem)] font-black uppercase leading-[1.02] [font-stretch:115%]">
          {copy.headline}
        </h2>
        <p data-testid="where-intro" className="mt-5 max-w-[56ch] text-lg leading-relaxed text-lp-on-navy">
          {copy.intro}
        </p>
        <figure data-testid="where-picture" className="mt-10 max-w-[840px]">
          <SitePicture id="together" sizes="(min-width: 880px) 840px, calc(100vw - 40px)" className="aspect-[16/9] rounded-[28px] sm:rounded-[36px]" />
        </figure>
        <ul className="mt-11 grid gap-4 md:grid-cols-3">
          {copy.promises.map((p) => (
            <li key={p.id} data-testid={`where-${p.id}`} className="rounded-[26px] bg-lp-navy p-6">
              <h3 className="font-sp-display text-xl font-extrabold">{p.title}</h3>
              <p className="mt-2 text-[15px] leading-relaxed text-lp-on-navy">{p.body}</p>
            </li>
          ))}
        </ul>
        <div className="mt-16 grid items-center gap-10 lg:grid-cols-2">
          <div className="min-w-0">
            <p className="text-lg leading-relaxed text-lp-on-navy sm:text-xl">{copy.belief}</p>
            <p data-testid="where-ratio" className="mt-4 font-sp-display text-[clamp(4.5rem,13vw,9rem)] font-black leading-[0.9] text-lp-saffron [font-stretch:115%]">
              {copy.ratio}
            </p>
            <p data-testid="where-vision" className="mt-4 text-lg font-semibold">
              {copy.vision}
            </p>
            <p data-testid="where-disclosure" className="mt-3 max-w-[56ch] text-sm leading-relaxed text-lp-on-navy">
              {copy.disclosure}
            </p>
          </div>
          <SplitCoin />
        </div>
      </div>
      <Bridge tone="dark" line={HOMEPAGE_COPY.bridges.where.line} />
      <div className="h-10" />
    </section>
  )
}
