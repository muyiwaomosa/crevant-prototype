import clsx from 'clsx'
import { HOMEPAGE_COPY } from '../copy'
import { Eyebrow } from '../ui/Story'

const copy = HOMEPAGE_COPY.how

/**
 * HOW SPLITPOST WORKS (final website brief, Nov 29): five principles, each
 * read as the problem it solves and how Splitpost helps, then its one-line
 * promise, beside a real screen of the Splitpost app captured with
 * illustrative sample people and data (labelled so). This presentation also
 * resolves BR-005, so there is no separate problem-to-solution list.
 *
 * The five stages first appear at a glance (decision D9), with the
 * founder-approved principle lines from the app's welcome post, each linking
 * to its step. Screens alternate sides on wide screens. The money step
 * carries its full disclosure right under it.
 */
export function How() {
  return (
    <section id="how" aria-labelledby="how-title" className="scroll-mt-16 overflow-x-clip bg-sp-bg text-sp-ink">
      <div className="mx-auto max-w-6xl px-4 pb-18 pt-20 sm:px-6 sm:pb-24 sm:pt-24 lg:pb-28 lg:pt-28">
        <Eyebrow>{copy.eyebrow}</Eyebrow>
        <h2 id="how-title" className="mt-4 max-w-3xl text-balance font-sp-display text-[clamp(2.2rem,7vw,4rem)] font-black leading-[0.98] tracking-[-0.02em] [font-stretch:108%]">
          {copy.headline}
        </h2>
        <p data-testid="how-intro" className="mt-5 max-w-2xl text-[1.08rem] leading-relaxed text-sp-muted sm:text-lg">
          {copy.intro}
        </p>
        <ol data-testid="how-overview" aria-label="The five principles" className="mt-10 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:mt-12 lg:grid-cols-5 lg:gap-3">
          {copy.steps.map((s, i) => (
            <li key={s.id} className={clsx('min-w-0', i === 4 && 'sm:col-span-2 lg:col-span-1')}>
              <a
                href={`#how-${s.id}`}
                data-testid={`how-overview-${s.id}`}
                className="group flex h-full items-start gap-3 rounded-2xl bg-white px-4 py-3.5 ring-1 ring-sp-ink/8 transition-[box-shadow,transform] hover:-translate-y-0.5 hover:shadow-[0_14px_30px_-18px_rgb(18_37_90/0.45)] focus-visible:outline focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-sp-link motion-reduce:transition-none lg:flex-col lg:gap-2 lg:px-4 lg:py-4"
              >
                <span aria-hidden="true" className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-sp-primary font-sp-display text-[12px] font-black tabular-nums text-white">
                  {s.number}
                </span>
                <span className="min-w-0">
                  <span className="block font-sp-display text-[1.02rem] font-black uppercase leading-tight tracking-[0.04em] text-sp-ink">{s.label}</span>
                  <span className="mt-1 block text-[14px] leading-snug text-sp-muted">{s.principle}</span>
                </span>
              </a>
            </li>
          ))}
        </ol>
        <ol className="mt-16 space-y-16 sm:mt-20 sm:space-y-24">
          {copy.steps.map((s, i) => (
            <li
              key={s.id}
              id={`how-${s.id}`}
              data-testid={`how-${s.id}`}
              className="grid scroll-mt-20 grid-cols-1 items-center gap-8 md:grid-cols-2 md:gap-14"
              aria-labelledby={`how-${s.id}-title`}
            >
              <div className={clsx('min-w-0', i % 2 === 1 && 'md:order-2')}>
                <p className="font-sp-display text-[13px] font-extrabold uppercase tracking-[0.18em] text-sp-link">
                  <span className="tabular-nums">{s.number}</span> <span aria-hidden="true">—</span> {s.label}
                </p>
                <h3 id={`how-${s.id}-title`} className="mt-2 text-balance font-sp-display text-[clamp(1.7rem,4.6vw,2.4rem)] font-black leading-tight [font-stretch:104%]">
                  {s.title}
                </h3>
                <p className="mt-5 text-[12px] font-extrabold uppercase tracking-[0.14em] text-sp-muted">{copy.problemLabel}</p>
                <p data-testid={`how-${s.id}-problem`} className="mt-1.5 max-w-md border-l-[3px] border-sp-accent pl-3.5 text-[1.02rem] font-semibold italic leading-snug text-sp-muted">
                  {s.problem}
                </p>
                <p className="mt-5 text-[12px] font-extrabold uppercase tracking-[0.14em] text-sp-link">{copy.answerLabel}</p>
                <div data-testid={`how-${s.id}-solution`} className="mt-1.5 max-w-md space-y-3 text-[1.06rem] leading-relaxed">
                  {s.body.map((p) => (
                    <p key={p}>{p}</p>
                  ))}
                </div>
                <p data-testid={`how-${s.id}-tagline`} className="mt-4 max-w-md font-sp-display text-[1.12rem] font-extrabold leading-snug text-sp-link">
                  {s.tagline}
                </p>
                {'note' in s && s.note && (
                  <p data-testid={`how-${s.id}-note`} className="mt-4 max-w-md rounded-2xl bg-sp-secondary-tint px-4 py-3 text-[14px] font-semibold leading-snug text-sp-ink">
                    {s.note}
                  </p>
                )}
              </div>
              <figure className={clsx('m-0 flex flex-col items-center', i % 2 === 1 && 'md:order-1')}>
                <div className="w-[min(72vw,260px)] overflow-hidden rounded-[34px] bg-[#11161c] p-[7px] shadow-[0_36px_70px_-36px_rgb(18_37_90/0.7)]">
                  <img src={s.screen} alt={s.alt} width={780} height={1688} loading="lazy" decoding="async" className="block h-auto w-full rounded-[28px]" />
                </div>
                <figcaption data-testid="screen-label" className="mt-4 max-w-[19rem] text-center text-[12px] leading-snug text-sp-muted">
                  {copy.screenLabel}
                </figcaption>
              </figure>
            </li>
          ))}
        </ol>
      </div>
    </section>
  )
}
