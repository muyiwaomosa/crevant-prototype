import { HOMEPAGE_COPY } from '../copy'
import { IncomeStack, SplitCoin } from '../ui/Illustrations'
import { SitePicture } from '../ui/SitePicture'
import { Eyebrow } from '../ui/Story'

const copy = HOMEPAGE_COPY.where

/**
 * WHERE (Jan 2, 2027): "Imagine knowing when you're ready to go full-time."
 * What changes for a creator, then how the income adds up: members and
 * supporters are the foundation, and the 50/50 ad split is a supplement on
 * top. Both are the long-term vision, with the disclosure right under them.
 */
export function Where() {
  const m = copy.income
  return (
    <section id="where" aria-labelledby="where-title" className="bg-lp-tint-cobalt pt-12 text-lp-ink">
      <div className="mx-auto max-w-6xl px-5 sm:px-6">
        <Eyebrow className="bg-white">{copy.eyebrow}</Eyebrow>
        <h2 id="where-title" className="mt-4 max-w-[22ch] font-sp-display text-[clamp(1.55rem,4.6vw,3.4rem)] font-black uppercase leading-[1.02] [font-stretch:115%]">
          {copy.headline}
        </h2>
        <p data-testid="where-intro" className="mt-5 max-w-[60ch] text-lg leading-relaxed text-lp-ink-2">
          {copy.intro}
        </p>
        <figure data-testid="where-picture" className="mt-10 max-w-[840px]">
          <SitePicture id="together" sizes="(min-width: 880px) 840px, calc(100vw - 40px)" className="aspect-[16/9] rounded-[28px] sm:rounded-[36px]" />
        </figure>
        <p data-testid="where-lead" className="mt-12 font-sp-display text-2xl font-extrabold">
          {copy.lead}
        </p>
        <ul className="mt-6 grid gap-4 md:grid-cols-2">
          {copy.promises.map((p) => (
            <li key={p.id} data-testid={`where-${p.id}`} className="rounded-[26px] bg-white p-6 shadow-[0_24px_40px_-30px_rgb(16_26_54/0.45)]">
              <h3 className="font-sp-display text-xl font-extrabold">{p.title}</h3>
              <p className="mt-2 text-[15px] leading-relaxed text-lp-ink-2">{p.body}</p>
            </li>
          ))}
        </ul>
        <div data-testid="where-income" className="mt-16">
          <div className="grid items-center gap-8 lg:grid-cols-2 lg:gap-14">
            <h3 className="font-sp-display text-[clamp(1.5rem,4vw,2.8rem)] font-black uppercase leading-[1.04] [font-stretch:115%]">{m.headline}</h3>
            <div>
              <IncomeStack />
              <p className="mt-2 text-center text-[13px] text-lp-ink-2">{m.chart.note}</p>
            </div>
          </div>
          <div className="mt-8 grid gap-4 lg:grid-cols-[1.15fr_0.85fr]">
            <div data-testid="where-foundation" className="flex flex-col rounded-[28px] bg-sp-primary p-7 text-white sm:p-9">
              <p className="w-fit rounded-full bg-white px-3 py-1 text-sm font-bold text-sp-primary">{m.foundation.label}</p>
              <h4 className="mt-5 font-sp-display text-[clamp(1.5rem,3.2vw,2.3rem)] font-extrabold leading-tight">{m.foundation.title}</h4>
              <p className="mt-3 max-w-[52ch] text-lg leading-relaxed">{m.foundation.body}</p>
              <p className="mt-auto pt-6 font-sp-display text-xl font-extrabold text-lp-saffron">{m.foundation.punch}</p>
            </div>
            <div data-testid="where-extra" className="rounded-[28px] bg-white p-7 shadow-[0_24px_40px_-30px_rgb(16_26_54/0.45)]">
              <p className="w-fit rounded-full bg-lp-saffron px-3 py-1 text-sm font-bold text-lp-ink">{m.extra.label}</p>
              <h4 className="mt-5 font-sp-display text-xl font-extrabold">{m.extra.title}</h4>
              <p data-testid="where-vision" className="mt-2 text-[15px] leading-relaxed text-lp-ink-2">
                {m.extra.vision}
              </p>
              <div className="mt-4 flex items-center justify-between gap-3 sm:justify-start sm:gap-6">
                <p data-testid="where-ratio" className="font-sp-display text-base font-black leading-snug min-[380px]:text-lg text-sp-primary sm:text-xl">
                  <span className="block whitespace-nowrap">{m.extra.ratioLines[0]}</span> <span className="block whitespace-nowrap">{m.extra.ratioLines[1]}</span>
                </p>
                <div className="w-14 shrink-0 min-[380px]:w-24 sm:w-28">
                  <SplitCoin />
                </div>
              </div>
              <p className="mt-4 text-[15px] font-semibold">{m.extra.punch}</p>
            </div>
          </div>
          <p data-testid="where-goal" className="mt-4 rounded-[28px] bg-lp-saffron px-7 py-10 text-center font-sp-display text-[clamp(1.35rem,3vw,2.2rem)] font-extrabold leading-snug text-lp-ink sm:px-14 sm:py-14">
            {m.goal.split(/(PAY|SAY)/).map((part, i) =>
              i % 2 ? (
                <strong key={part} className="inline-block rounded-xl bg-sp-primary px-2.5 font-black text-white [font-stretch:115%]">
                  {part}
                </strong>
              ) : (
                part
              ),
            )}
          </p>
          <p data-testid="where-belief" className="mt-8 text-lg font-semibold">
            {m.belief}
          </p>
          <p data-testid="where-disclosure" className="mt-3 max-w-[60ch] text-sm leading-relaxed text-lp-ink-2">
            {copy.disclosure}
          </p>
        </div>
      </div>
      <div className="h-16" />
    </section>
  )
}
