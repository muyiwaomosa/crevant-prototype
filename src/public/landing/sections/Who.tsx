import clsx from 'clsx'
import { HeartCrack, Lightbulb, Route, type LucideIcon } from 'lucide-react'
import { HOMEPAGE_COPY } from '../copy'
import type { SitePictureKey } from '../media'
import { SitePicture } from '../ui/SitePicture'
import { Eyebrow } from '../ui/Story'

const copy = HOMEPAGE_COPY.who

type Look = { picture: SitePictureKey } | { Icon: LucideIcon; tint: string }
/** Photo cards and colour cards, alternating like a checkerboard. */
const LOOKS: Record<(typeof copy.cards)[number]['id'], Look> = {
  quit: { picture: 'fullTime' },
  algorithms: { Icon: Route, tint: 'bg-sp-primary text-white' },
  audience: { picture: 'leader' },
  losing: { Icon: HeartCrack, tint: 'bg-lp-coral text-lp-ink' },
  inspires: { picture: 'originalCreator' },
  stuck: { Icon: Lightbulb, tint: 'bg-lp-saffron text-lp-ink' },
}

/** WHO (Jan 2, 2027): creators named by what they are struggling with, six cards. Creators only. */
export function Who() {
  return (
    <section id="who" aria-labelledby="who-title" className="bg-lp-tint-saffron pt-10 text-lp-ink">
      <div className="mx-auto max-w-6xl px-5 sm:px-6">
        <div className="mx-auto max-w-3xl text-center">
          <Eyebrow className="bg-white">{copy.eyebrow}</Eyebrow>
          <h2 id="who-title" className="mt-4 font-sp-display text-[clamp(1.55rem,4.6vw,3.4rem)] font-black uppercase leading-[1.02] [font-stretch:115%]">
            {copy.headline}
          </h2>
        </div>
        <ul className="mt-12 grid gap-5 md:grid-cols-2 lg:grid-cols-3">
          {copy.cards.map((c) => {
            const look = LOOKS[c.id]
            const photo = 'picture' in look
            return (
              <li key={c.id} data-testid={`who-${c.id}`} className={clsx('flex flex-col overflow-hidden rounded-[28px] shadow-[0_24px_40px_-30px_rgb(16_26_54/0.45)]', photo ? 'bg-white' : look.tint)}>
                {photo ? (
                  <SitePicture id={look.picture} sizes="(min-width: 1024px) 370px, (min-width: 768px) 50vw, 100vw" className="aspect-[4/3]" />
                ) : (
                  <look.Icon className="ml-6 mt-7 h-14 w-14" strokeWidth={1.75} aria-hidden="true" />
                )}
                <div className={clsx('px-6 pb-7 pt-5', !photo && 'mt-auto')}>
                  <h3 className={clsx('font-sp-display font-extrabold leading-tight', photo ? 'text-xl' : 'text-2xl')}>{c.title}</h3>
                  <p className={clsx('mt-2.5 text-base leading-relaxed', photo && 'text-lp-ink-2')}>{c.body}</p>
                </div>
              </li>
            )
          })}
        </ul>
      </div>
      <div className="h-16" />
    </section>
  )
}
