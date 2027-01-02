import clsx from 'clsx'
import { HOMEPAGE_COPY } from '../copy'
import { SplitCoin } from '../ui/Illustrations'
import { SitePicture } from '../ui/SitePicture'
import { Eyebrow } from '../ui/Story'

const copy = HOMEPAGE_COPY.where

/**
 * WHERE (Jan 2, 2027): "Imagine knowing when you're ready to go full-time."
 * The opposite of each WHY beat, then the shared success: 50% for creators
 * and 50% for Splitpost, always the long-term vision, with the disclosure
 * (memberships and revenue sharing are not here yet) right under it.
 */
export function Where() {
  const s = copy.shared
  return (
    <section id="where" aria-labelledby="where-title" className="bg-lp-ink pt-12 text-white">
      <div className="mx-auto max-w-6xl px-5 sm:px-6">
        <Eyebrow tone="dark">{copy.eyebrow}</Eyebrow>
        <h2 id="where-title" className="mt-4 max-w-[22ch] font-sp-display text-[clamp(1.55rem,4.6vw,3.4rem)] font-black uppercase leading-[1.02] [font-stretch:115%]">
          {copy.headline}
        </h2>
        <p data-testid="where-intro" className="mt-5 max-w-[60ch] text-lg leading-relaxed text-lp-on-navy">
          {copy.intro}
        </p>
        <figure data-testid="where-picture" className="mt-10 max-w-[840px]">
          <SitePicture id="together" sizes="(min-width: 880px) 840px, calc(100vw - 40px)" className="aspect-[16/9] rounded-[28px] sm:rounded-[36px]" />
        </figure>
        <p data-testid="where-lead" className="mt-12 font-sp-display text-2xl font-extrabold">
          {copy.lead}
        </p>
        <ul className="mt-6 grid gap-4 md:grid-cols-6">
          {copy.promises.map((p, i) => (
            <li key={p.id} data-testid={`where-${p.id}`} className={clsx('rounded-[26px] bg-lp-navy p-6', i < 2 ? 'md:col-span-3' : 'md:col-span-2')}>
              <h3 className="font-sp-display text-xl font-extrabold">{p.title}</h3>
              <p className="mt-2 text-[15px] leading-relaxed text-lp-on-navy">{p.body}</p>
            </li>
          ))}
        </ul>
        <div data-testid="where-shared" className="mt-16 grid items-center gap-10 lg:grid-cols-[1.3fr_0.7fr]">
          <div className="min-w-0">
            <h3 className="font-sp-display text-2xl font-extrabold">{s.title}</h3>
            <p data-testid="where-vision" className="mt-3 max-w-[56ch] text-lg leading-relaxed text-lp-on-navy">
              {s.vision}
            </p>
            <p data-testid="where-ratio" className="mt-6 font-sp-display text-[clamp(1.7rem,5.4vw,3.6rem)] font-black leading-[1.05] text-lp-saffron [font-stretch:115%]">
              <span className="block">{s.ratioLines[0]}</span> <span className="block">{s.ratioLines[1]}</span>
            </p>
            <p data-testid="where-belief" className="mt-6 text-lg font-semibold">
              {s.belief}
            </p>
            <p data-testid="where-disclosure" className="mt-3 max-w-[60ch] text-sm leading-relaxed text-lp-on-navy">
              {copy.disclosure}
            </p>
          </div>
          <SplitCoin />
        </div>
      </div>
      <div className="h-16" />
    </section>
  )
}
