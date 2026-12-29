import clsx from 'clsx'
import type { ReactNode } from 'react'
import { HOMEPAGE_COPY } from '../copy'
import { CoinStack, Pyramid, ReachChart } from '../ui/Illustrations'
import { SitePicture } from '../ui/SitePicture'
import { Bridge, Eyebrow } from '../ui/Story'

const copy = HOMEPAGE_COPY.why

/**
 * WHY (Dec 29 rebuild): "You work like a professional. You're paid like
 * it's a hobby." Three beats, each with its own picture: the algorithm
 * (followers climb, who sees you swings), the pyramid (the platform keeps
 * the money), and reactions (the reaction takes the views and the earnings,
 * shown with illustrative figures and coins, never amounts). Then the
 * verdict and the bridge into WHO.
 */
export function Why() {
  const [algorithm, pyramid, reactions] = copy.beats
  return (
    <section id="why" aria-labelledby="why-title" className="scroll-mt-16 bg-white pt-10 text-lp-ink">
      <div className="mx-auto max-w-6xl px-5 sm:px-6">
        <div className="mx-auto max-w-3xl text-center">
          <Eyebrow>{copy.eyebrow}</Eyebrow>
          <h2 id="why-title" className="mt-4 font-sp-display text-[clamp(1.55rem,4.6vw,3.4rem)] font-black uppercase leading-[1.02] [font-stretch:115%]">
            <span className="block">{copy.headlineLines[0]}</span> <span className="block">{copy.headlineLines[1]}</span>
          </h2>
          <p data-testid="why-intro" className="mx-auto mt-5 max-w-[60ch] text-lg leading-relaxed text-lp-ink-2 sm:text-xl">
            {copy.intro}
          </p>
          <p data-testid="why-not-your-fault" className="mt-4 text-lg font-semibold">
            {copy.notYourFault}
          </p>
        </div>
        <figure data-testid="why-picture" className="mx-auto mt-10 max-w-[740px]">
          <SitePicture id="hustle" sizes="(min-width: 780px) 740px, calc(100vw - 40px)" className="aspect-[4/3] rounded-[28px] sm:aspect-[16/9] sm:rounded-[36px]" />
        </figure>

        <Beat beat={algorithm} art={<div className="rounded-[32px] bg-[linear-gradient(160deg,var(--color-lp-tint-cobalt),var(--color-lp-tint-violet))] p-6 sm:p-7"><ReachChart /><p className="mt-2 text-center text-[13px] text-lp-ink-2">{copy.chart.note}</p></div>} />
        <Beat flip beat={pyramid} art={<div className="rounded-[32px] bg-[linear-gradient(160deg,var(--color-lp-tint-saffron),#fdeddf)] p-6 sm:p-7"><Pyramid /></div>} />
        <Beat beat={reactions} art={<ReactionCompare />} />

        <div data-testid="why-verdict" className="mx-auto mt-24 max-w-4xl rounded-[36px] bg-lp-ink px-6 py-14 text-center text-white">
          <p className="font-sp-display text-[clamp(1.3rem,4vw,2.9rem)] font-black uppercase leading-[1.05] [font-stretch:115%]">{copy.verdict.headline}</p>
          <p className="mt-4 text-lg text-lp-on-navy">{copy.verdict.body}</p>
        </div>
      </div>
      <Bridge line={HOMEPAGE_COPY.bridges.why.line} sub={HOMEPAGE_COPY.bridges.why.sub} />
      <div className="h-10" />
    </section>
  )
}

function Beat({ beat, art, flip }: { beat: (typeof copy.beats)[number]; art: ReactNode; flip?: boolean }) {
  return (
    <article data-testid={`why-${beat.id}`} className="mt-20 grid items-center gap-9 sm:mt-24 lg:grid-cols-2 lg:gap-14">
      <div className={clsx('min-w-0', flip && 'lg:order-2')}>
        <p className="font-sp-display text-[15px] font-black text-lp-coral-text [font-stretch:115%]">{beat.number}</p>
        <h3 className="mt-2 font-sp-display text-[clamp(1.4rem,2.4vw,1.75rem)] font-extrabold leading-tight">{beat.title}</h3>
        <div className="mt-4 space-y-3 text-[1.05rem] leading-relaxed text-lp-ink">
          {beat.body.map((b) => (
            <p key={b}>{b}</p>
          ))}
        </div>
        <p data-testid="why-punch" className="mt-5 font-sp-display text-[clamp(1.3rem,2.3vw,1.7rem)] font-black leading-snug text-sp-primary">
          {beat.punch}
        </p>
      </div>
      <div className="min-w-0">{art}</div>
    </article>
  )
}

/** Beat three: the original creator, faded, beside the reaction that took the views. Illustrative figures; coins, never amounts. */
function ReactionCompare() {
  const r = copy.reactions
  const card = (side: 'original' | 'reaction') => {
    const c = r[side]
    const hot = side === 'reaction'
    return (
      <figure data-testid={`why-${side}`} className={clsx('relative m-0 overflow-hidden rounded-3xl shadow-[0_24px_40px_-26px_rgb(16_26_54/0.55)]', hot && 'outline outline-4 outline-lp-saffron sm:scale-[1.04]')}>
        <SitePicture id={hot ? 'reaction' : 'original'} sizes="(min-width: 1024px) 230px, 42vw" className={clsx('aspect-[3/4]', !hot && 'grayscale-[0.9] brightness-[0.82]')} />
        <span className="absolute left-3 top-3 rounded-full bg-lp-ink/75 px-2.5 py-1 text-[13px] font-bold text-white">{c.label}</span>
        <figcaption className="absolute inset-x-1.5 bottom-1.5 grid gap-1 min-[380px]:inset-x-2.5 min-[380px]:bottom-2.5 min-[380px]:gap-1.5">
          <span className={clsx('flex items-center gap-1.5 rounded-xl leading-tight bg-white px-1.5 py-1.5 min-[380px]:px-2 font-sp-display text-[11px] font-black min-[380px]:text-[13px] sm:gap-2 sm:px-2.5 sm:text-[15px]', hot ? 'text-lp-coral-text' : 'text-lp-ink-2')}>{c.views}</span>
          <span className={clsx('flex items-center gap-1.5 rounded-xl leading-tight bg-white px-1.5 py-1.5 min-[380px]:px-2 font-sp-display text-[11px] font-black min-[380px]:text-[13px] sm:gap-2 sm:px-2.5 sm:text-[15px]', hot ? 'text-lp-coral-text' : 'text-lp-ink-2')}>
            <CoinStack full={hot} />
            {c.earned}
          </span>
        </figcaption>
      </figure>
    )
  }
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2.5 rounded-[32px] bg-[linear-gradient(160deg,var(--color-lp-tint-coral),var(--color-lp-tint-violet))] p-4 sm:gap-4 sm:p-6">
      {card('original')}
      <div aria-hidden="true" className="grid justify-items-center text-2xl font-black text-lp-coral">
        <span className="hidden text-xs font-bold text-lp-ink-2 sm:block">{r.arrow}</span>→
      </div>
      {card('reaction')}
      <p className="col-span-3 mt-1 text-center text-[13px] text-lp-ink-2">{r.note}</p>
    </div>
  )
}
