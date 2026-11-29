import { Compass, HandHeart, PenLine, UserRound, Users } from 'lucide-react'
import { MySplitIcon } from '../../../components/MySplitIcon'
import { HOMEPAGE_COPY } from '../copy'
import { Eyebrow } from '../ui/Story'

const copy = HOMEPAGE_COPY.account
const ICONS = [Compass, Users, PenLine, HandHeart, MySplitIcon]

/**
 * One account. One journey. (final website brief, Nov 29): one member at the
 * centre of the five Splitpost principles. The picture shows one person and
 * one ring of principles, never two account types, and nothing about
 * qualification: creator and supporter qualification stay independent, as
 * the economic rules say. The drawing is decorative; the five principles are
 * named in HOW, and the words beside it carry the meaning.
 */
export function OneAccount() {
  const n = copy.principles.length
  return (
    <section id="account" aria-labelledby="account-title" className="scroll-mt-16 bg-white text-sp-ink">
      <div className="mx-auto grid max-w-6xl grid-cols-1 items-center gap-12 px-4 pb-18 pt-20 sm:px-6 sm:pb-24 sm:pt-24 lg:grid-cols-[1.05fr_0.95fr] lg:gap-16 lg:pb-28 lg:pt-28">
        <div className="min-w-0">
          <Eyebrow>{copy.eyebrow}</Eyebrow>
          <h2 id="account-title" className="mt-4 text-balance font-sp-display text-[clamp(2.2rem,7vw,3.8rem)] font-black leading-[0.98] tracking-[-0.02em] [font-stretch:108%]">
            {copy.headline}
          </h2>
          <div data-testid="account-body" className="mt-6 max-w-xl space-y-3 text-[1.1rem] leading-relaxed sm:text-lg">
            {copy.body.map((p) => (
              <p key={p}>{p}</p>
            ))}
          </div>
          <div data-testid="account-closing" className="mt-8">
            <p className="font-sp-display text-[clamp(1.5rem,4.4vw,2.2rem)] font-black leading-tight text-sp-link">{copy.closing[0]}</p>
            <p className="mt-1.5 font-sp-display text-[clamp(1.15rem,3.2vw,1.45rem)] font-extrabold leading-snug">{copy.closing[1]}</p>
          </div>
        </div>

        <div aria-hidden="true" data-testid="account-visual" className="relative mx-auto aspect-square w-full max-w-[22rem] sm:max-w-[26rem]">
          {/* The ring the five principles sit on, with an apricot arc: one journey through all of them. */}
          <svg viewBox="0 0 100 100" className="absolute inset-0 h-full w-full overflow-visible">
            <circle cx="50" cy="50" r="38" fill="none" stroke="var(--color-sp-secondary)" strokeWidth="1.2" />
            <circle cx="50" cy="50" r="38" fill="none" stroke="var(--color-sp-accent)" strokeWidth="1.6" strokeLinecap="round" strokeDasharray="60 239" transform="rotate(-90 50 50)" />
          </svg>
          {/* The one member, at the centre. */}
          <div className="absolute left-1/2 top-1/2 grid h-[34%] w-[34%] -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-sp-primary text-white shadow-[0_24px_50px_-22px_rgb(31_61_180/0.85)] ring-[10px] ring-sp-secondary-tint">
            <UserRound className="h-[46%] w-[46%]" strokeWidth={1.75} />
          </div>
          {copy.principles.map((label, i) => {
            const a = (-90 + (360 / n) * i) * (Math.PI / 180)
            const Icon = ICONS[i]
            return (
              <div
                key={label}
                data-testid="account-principle"
                className="absolute flex -translate-x-1/2 -translate-y-1/2 flex-col items-center gap-1.5"
                style={{ left: `${50 + 38 * Math.cos(a)}%`, top: `${50 + 38 * Math.sin(a)}%` }}
              >
                <span className="grid h-12 w-12 place-items-center rounded-full bg-white text-sp-link shadow-[0_10px_24px_-12px_rgb(18_37_90/0.55)] ring-1 ring-sp-ink/8 sm:h-14 sm:w-14">
                  <Icon className="h-5 w-5 sm:h-6 sm:w-6" />
                </span>
                <span className="rounded-full bg-sp-bg px-2.5 py-0.5 font-sp-display text-[12.5px] font-extrabold sm:text-[13.5px]">{label}</span>
              </div>
            )
          })}
        </div>
      </div>
    </section>
  )
}
