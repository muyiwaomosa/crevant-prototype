import clsx from 'clsx'
import { HOMEPAGE_COPY } from '../copy'
import type { SitePictureKey } from '../media'
import { SitePicture } from '../ui/SitePicture'
import { Bridge, Eyebrow } from '../ui/Story'

const copy = HOMEPAGE_COPY.who

const CARDS: Record<(typeof copy.cards)[number]['id'], { picture: SitePictureKey; tag: string }> = {
  leaders: { picture: 'leader', tag: 'bg-lp-tint-violet text-lp-violet-text' },
  'full-time': { picture: 'fullTime', tag: 'bg-lp-tint-coral text-lp-coral-text' },
  originals: { picture: 'originalCreator', tag: 'bg-lp-tint-sea text-lp-sea-text' },
}

/** WHO (Dec 29 rebuild): three kinds of creator, each with a photograph. Creators only. */
export function Who() {
  return (
    <section id="who" aria-labelledby="who-title" className="bg-lp-tint-saffron pt-10 text-lp-ink">
      <div className="mx-auto max-w-6xl px-5 sm:px-6">
        <div className="mx-auto max-w-3xl text-center">
          <Eyebrow className="bg-white">{copy.eyebrow}</Eyebrow>
          <h2 id="who-title" className="mt-4 font-sp-display text-[clamp(1.55rem,4.6vw,3.4rem)] font-black uppercase leading-[1.02] [font-stretch:115%]">
            {copy.headline}
          </h2>
          <p data-testid="who-intro" className="mx-auto mt-5 max-w-[56ch] text-lg leading-relaxed text-lp-ink-2">
            {copy.intro}
          </p>
        </div>
        <ul className="mt-12 grid gap-5 md:grid-cols-3">
          {copy.cards.map((c) => (
            <li key={c.id} data-testid={`who-${c.id}`} className="overflow-hidden rounded-[28px] bg-white shadow-[0_24px_40px_-30px_rgb(16_26_54/0.45)]">
              <SitePicture id={CARDS[c.id].picture} sizes="(min-width: 768px) 370px, 100vw" className="aspect-[4/3]" />
              <div className="px-5 pb-6 pt-5">
                <span className={clsx('inline-block rounded-full px-3 py-1.5 text-sm font-extrabold', CARDS[c.id].tag)}>{c.tag}</span>
                <p className="mt-3 text-base leading-relaxed text-lp-ink-2">{c.body}</p>
              </div>
            </li>
          ))}
        </ul>
      </div>
      <Bridge line={HOMEPAGE_COPY.bridges.who.line} />
      <div className="h-10" />
    </section>
  )
}
