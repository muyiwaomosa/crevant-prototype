import clsx from 'clsx'
import { HOMEPAGE_COPY } from '../copy'
import type { SitePictureKey } from '../media'
import { Phone } from '../ui/SitePicture'
import { Eyebrow } from '../ui/Story'

const copy = HOMEPAGE_COPY.how
type StepId = (typeof copy.steps)[number]['id']

const SCREENS: Partial<Record<StepId, SitePictureKey>> = { reach: 'screenHome', credit: 'screenReaction', insights: 'screenInsights', split: 'screenSplit' }
const TINTS: Record<StepId, string> = {
  reach: 'bg-lp-tint-cobalt',
  discover: 'bg-lp-tint-sea',
  memberships: 'bg-lp-tint-saffron',
  credit: 'bg-lp-tint-coral',
  insights: 'bg-lp-tint-violet',
  moderation: 'bg-lp-tint-cobalt',
  split: 'bg-lp-tint-sea',
}

/**
 * HOW (Jan 2, 2027): seven steps. Four show a real screen of the app with
 * illustrative sample data (labelled so); the others are drawn examples.
 * Memberships are marked Planned. Home is described as it is built, and the
 * line under the steps says what can't be promised.
 */
export function How() {
  return (
    <section id="how" aria-labelledby="how-title" className="scroll-mt-16 bg-white pt-10 text-lp-ink">
      <div className="mx-auto max-w-6xl px-5 sm:px-6">
        <Eyebrow>{copy.eyebrow}</Eyebrow>
        <h2 id="how-title" className="mt-4 max-w-[24ch] font-sp-display text-[clamp(1.55rem,4.6vw,3.4rem)] font-black uppercase leading-[1.02] [font-stretch:115%]">
          {copy.headline}
        </h2>
        <p data-testid="how-intro" className="mt-5 text-lg text-lp-ink-2">
          {copy.intro}
        </p>
        <ol className="mt-11 grid gap-5 md:grid-cols-2 lg:grid-cols-6">
          {copy.steps.map((s, i) => {
            const screen = SCREENS[s.id]
            // Two, three, two across on a wide screen; the last one stands alone at two across.
            const wide = i < 2 || i > 4
            return (
              <li
                key={s.id}
                id={`how-${s.id}`}
                data-testid={`how-step-${s.id}`}
                className={clsx('flex min-w-0 flex-col overflow-hidden rounded-[28px] ring-1 ring-lp-line', wide ? 'lg:col-span-3' : 'lg:col-span-2', i === 6 && 'md:col-span-2')}
              >
                <div className={clsx('grid h-[280px] overflow-hidden px-6', screen ? 'items-start justify-items-center pt-8' : 'place-items-center', TINTS[s.id])}>
                  {screen ? <Phone id={screen} sizes="230px" className="w-[230px] rounded-[30px] p-1.5" /> : <Example id={s.id} />}
                </div>
                <div className="flex-1 bg-white p-6">
                  <p className="flex items-center gap-2.5 font-sp-display text-[15px] font-black text-lp-coral-text [font-stretch:115%]">
                    {s.number}
                    {'planned' in s && <span className="rounded-full bg-lp-saffron px-2.5 py-1 font-sans text-xs font-bold text-lp-ink [font-stretch:100%]">{copy.planned}</span>}
                  </p>
                  <h3 className="mt-2 font-sp-display text-xl font-extrabold leading-tight">{s.title}</h3>
                  <p className="mt-1.5 font-bold text-sp-primary">{s.feature}</p>
                  {s.body.map((b) => (
                    <p key={b} className="mt-2.5 text-[15px] leading-relaxed text-lp-ink-2">
                      {b}
                    </p>
                  ))}
                </div>
              </li>
            )
          })}
        </ol>
        <p data-testid="how-screen-label" className="mt-8 text-[13px] text-lp-ink-2">
          {copy.screenLabel}
        </p>
        <p data-testid="how-reach" className="mt-2 max-w-[70ch] text-[13px] text-lp-ink-2">
          {copy.reach}
        </p>
      </div>
      <div className="h-16" />
    </section>
  )
}

const card = 'w-full max-w-[280px] rounded-[24px] bg-white p-5 shadow-[0_24px_40px_-26px_rgb(16_26_54/0.45)]'

/** The steps without an app screen, drawn with the copy's own words. No amounts. */
function Example({ id }: { id: StepId }) {
  const a = copy.art
  if (id === 'discover')
    return (
      <div className={card}>
        <p className="font-sp-display text-base font-extrabold">{a.discover.title}</p>
        <p className="mt-3 flex flex-wrap gap-2">
          {a.discover.topics.map((t, i) => (
            <span key={t} className={clsx('rounded-full px-3 py-1.5 text-sm font-semibold', i % 3 === 0 ? 'bg-sp-primary text-white' : 'bg-lp-surface text-lp-ink')}>
              {t}{' '}
            </span>
          ))}
        </p>
      </div>
    )
  if (id === 'memberships')
    return (
      <div className={card}>
        <p className="font-sp-display text-base font-extrabold">{a.memberships.title}</p>
        <div aria-hidden="true" className="mt-3 flex -space-x-2.5">
          {['bg-sp-primary', 'bg-lp-coral', 'bg-lp-saffron', 'bg-sp-secondary', 'bg-lp-violet-text'].map((c) => (
            <span key={c} className={clsx('h-10 w-10 rounded-full ring-3 ring-white', c)} />
          ))}
          <span className="grid h-10 w-10 place-items-center rounded-full border-2 border-dashed border-lp-ink-2/50 bg-white text-lg font-bold text-lp-ink-2 ring-3 ring-white">+</span>
        </div>
        <div aria-hidden="true" className="mt-4 h-3 overflow-hidden rounded-full bg-lp-surface">
          <div className="h-full w-3/5 rounded-full bg-lp-saffron" />
        </div>
        <p className="mt-2.5 text-sm font-semibold text-lp-ink-2">{a.memberships.line}</p>
      </div>
    )
  return (
    <div className={card}>
      <p className="font-sp-display text-base font-extrabold">{a.moderation.title}</p>
      <p className="mt-1 text-[15px] text-lp-ink-2">{a.moderation.reason}</p>
      <p className="mt-4 rounded-full bg-sp-primary px-4 py-2.5 text-center text-sm font-bold text-white">{a.moderation.action}</p>
    </div>
  )
}
