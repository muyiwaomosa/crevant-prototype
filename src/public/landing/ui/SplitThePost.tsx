import clsx from 'clsx'
import { BadgeCheck, Bookmark, Heart, MessageCircle, MoreHorizontal, Send } from 'lucide-react'
import { MySplitIcon } from '../../../components/MySplitIcon'
import { HOMEPAGE_COPY } from '../copy'
import { HERO_POST } from '../photos'

/**
 * The hero picture (website redesign, building on UX-004-01 and
 * SP-BRAND-003): the Splitpost logo, expanded into one real-looking post.
 *
 * The logo is a card split by a diagonal band: ivory above, seafoam below,
 * an apricot line in the gap. Here the two pieces are one post and the two
 * sides of its success:
 *   * the creator's side (ivory) is the post as any social app shows it: a
 *     fictional home baker (labelled SAMPLE) with her handle, a first-person
 *     caption, a natural photo and the post's like, comment, share and save
 *     counts. A quiet "Eligible for a split" tag is her recognition, with no
 *     amount;
 *   * the supporters' side (seafoam) is her followers engaging with that same
 *     post: the helpful comment the caption thanks, a share and a save. The
 *     comment and the share carry the recognized state; the save does not, so
 *     the picture never suggests that every interaction counts;
 *   * where the pieces meet, on the apricot line, one neutral "Shared value"
 *     marker joins the creator and her supporters. No amount, currency,
 *     coins or percentages anywhere.
 * The cut follows the logo's geometry: it rises by 0.169 of the width from
 * left to right (4.05 over 24 in the logo). The counts are engagement
 * counts only. The drawing is decorative; a description is given to screen
 * readers instead, and the caption below it is visible text.
 */

const split = HOMEPAGE_COPY.split
/** The logo's cut, as a share of the width (4.05 / 24). */
const RISE = '16.9cqw'
/** The gap between the pieces, where the apricot line shows. */
const GAP = '4.5cqw'

type Person = (typeof HERO_POST.community)[number]

const lift = 'shadow-[0_6px_14px_-10px_rgb(18_48_45/0.6)]'

function Face({ src, id, size = 'h-8 w-8', ring = 'ring-white' }: { src: string; id: string; size?: string; ring?: string }) {
  return <img data-photo={id} src={src} width={160} height={160} alt="" decoding="async" className={clsx(size, 'shrink-0 rounded-full object-cover ring-2', ring)} />
}

function Count({ icon: Icon, value, label, filled }: { icon: typeof Heart; value: string; label: string; filled?: boolean }) {
  return (
    <span data-testid={`hero-count-${label}`} className="inline-flex items-center gap-1 text-[12px] font-semibold tabular-nums text-sp-ink">
      <Icon className={clsx('h-[17px] w-[17px]', filled ? 'fill-[#e0565b] text-[#e0565b]' : 'text-sp-ink')} strokeWidth={2} />
      {value}
    </span>
  )
}

function Recognized({ compact }: { compact?: boolean }) {
  return (
    <span
      data-testid="hero-recognized"
      className={clsx('inline-flex items-center gap-1 rounded-full bg-sp-primary font-bold text-white', compact ? 'p-0.5' : 'py-0.5 pl-1 pr-2 text-[10.5px]')}
    >
      <BadgeCheck className="h-3.5 w-3.5" />
      {!compact && HERO_POST.recognizedLabel}
    </span>
  )
}

export function SplitThePost({ className }: { className?: string }) {
  const p = HERO_POST
  const [amira, daniel, leah] = p.community as readonly Person[]
  const [share, save] = p.activity
  const ActivityIcon = { share: Send, save: Bookmark } as const
  return (
    <figure data-testid="hero-scene" className={clsx('relative m-0 mx-auto w-full max-w-[24rem] [container-type:inline-size] lg:max-w-[26rem]', className)}>
      <div aria-hidden="true" className="relative">
        {/* The creator's side: her post, cut on the logo's diagonal. */}
        <div data-testid="split-creator-piece" className="relative z-10 [filter:drop-shadow(0_20px_26px_rgb(0_0_0/0.34))]">
          <div className="overflow-hidden rounded-[22px] bg-sp-bg text-sp-ink" style={{ clipPath: `polygon(0 0, 100% 0, 100% calc(100% - ${RISE}), 0 100%)` }}>
            <div className="flex items-center gap-2.5 px-3.5 pb-2 pt-3">
              <Face id={p.creator.avatar.id} src={p.creator.avatar.src} size="h-9 w-9" />
              <div className="min-w-0 leading-tight">
                <p className="truncate text-[13.5px] font-bold">{p.creator.name}</p>
                <p className="truncate text-[12px] text-sp-muted">
                  {p.creator.handle} · {p.creator.time}
                </p>
              </div>
              <span className="ml-auto rounded-full bg-white px-2 py-0.5 text-[9.5px] font-extrabold uppercase tracking-[0.1em] text-sp-muted">Sample</span>
              <MoreHorizontal className="h-4 w-4 shrink-0 text-sp-muted" />
            </div>
            <p data-testid="hero-post-caption" className="px-3.5 pb-2.5 text-[12.5px] leading-snug text-sp-ink min-[400px]:text-[13px]">
              {p.caption}
            </p>
            <img
              data-photo={p.media.id}
              src={`${p.media.base}-640.webp`}
              srcSet={p.media.widths.map((w) => `${p.media.base}-${w}.webp ${w}w`).join(', ')}
              sizes="(min-width: 1024px) 416px, min(384px, 92vw)"
              width={p.media.width}
              height={p.media.height}
              alt=""
              decoding="async"
              fetchPriority="high"
              className="block aspect-[2/1] w-full object-cover object-[50%_62%] sm:aspect-[16/9]"
            />
            {/* The post's engagement, then the creator's recognition, above the cut at the right. */}
            <div data-testid="hero-counts" className="flex items-center gap-3.5 px-3.5 pt-2.5">
              <Count icon={Heart} value={p.counts.likes} label="likes" filled />
              <Count icon={MessageCircle} value={p.counts.comments} label="comments" />
              <Count icon={Send} value={p.counts.shares} label="shares" />
              <Count icon={Bookmark} value={p.counts.saves} label="saves" />
            </div>
            <div className="px-3.5 pt-2" style={{ paddingBottom: `calc(${RISE} * 0.62)` }}>
              <span data-testid="hero-split-tag" className="inline-flex items-center gap-1.5 rounded-full bg-sp-secondary-tint py-1 pl-1.5 pr-2.5 text-[11px] font-bold text-sp-link">
                <MySplitIcon className="h-3.5 w-3.5" />
                {p.splitTag}
              </span>
            </div>
          </div>
        </div>

        {/* The supporters' side: the same post's followers, on the same diagonal, in seafoam. */}
        <div className="relative" style={{ marginTop: `calc(-1 * ${RISE} + ${GAP})` }}>
          {/* The apricot line, behind both pieces: it shows only in the gap, as in the logo. */}
          <svg
            data-testid="gold-seam"
            aria-hidden="true"
            viewBox="0 0 100 16.9"
            preserveAspectRatio="none"
            className="pointer-events-none absolute inset-x-0 -z-10 w-full overflow-visible"
            style={{ top: `calc(-1 * ${GAP} / 2)`, height: RISE }}
          >
            <line x1="3" y1="16.4" x2="97" y2="0.5" stroke="var(--color-sp-accent)" strokeWidth="6" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
          </svg>
          {/* Where the two sides meet: one neutral marker of shared value, no amount. */}
          <div
            data-testid="hero-shared"
            className="absolute z-20 flex -translate-y-1/2 items-center gap-1.5 rounded-full bg-white py-1 pl-1 pr-2.5 shadow-[0_10px_22px_-10px_rgb(0_0_0/0.55)] ring-1 ring-sp-accent/60"
            style={{ right: '7%', top: `calc(-1 * ${GAP} / 2 + ${RISE} * 0.2)` }}
          >
            <span className="flex -space-x-1.5">
              <Face id={p.creator.avatar.id} src={p.creator.avatar.src} size="h-6 w-6" ring="ring-sp-accent" />
              <Face id={amira.id} src={amira.src} size="h-6 w-6" />
              <Face id={daniel.id} src={daniel.src} size="h-6 w-6" />
            </span>
            <MySplitIcon className="h-4 w-4 text-sp-link" />
            <span className="text-[11px] font-extrabold text-sp-ink">{p.sharedLabel}</span>
          </div>
          <div data-testid="split-community-piece" className="relative z-10 [filter:drop-shadow(0_20px_26px_rgb(0_0_0/0.3))]">
            <div
              className="rounded-[22px] bg-sp-secondary px-3.5 pb-4 text-sp-ink"
              style={{ clipPath: `polygon(0 ${RISE}, 100% 0, 100% 100%, 0 100%)`, paddingTop: `calc(${RISE} + 0.5rem)` }}
            >
              <div data-testid="hero-comment" className="flex items-start gap-2">
                <Face id={amira.id} src={amira.src} />
                <div className="flex min-w-0 flex-1 flex-col items-start gap-1">
                  <div className={clsx('max-w-full rounded-2xl rounded-tl-md bg-white px-3 py-1.5 text-left leading-snug', lift)}>
                    <span className="block text-[11.5px] font-bold">{p.comment.name}</span>
                    <span className="block text-[12px] text-sp-ink">{p.comment.text}</span>
                  </div>
                  <Recognized />
                </div>
              </div>
              <ul className="mt-2.5 flex flex-wrap gap-1.5">
                {[
                  { a: share, who: daniel },
                  { a: save, who: leah },
                ].map(({ a, who }) => {
                  const Icon = ActivityIcon[a.kind as keyof typeof ActivityIcon]
                  return (
                    <li key={a.name} data-testid="hero-activity" className={clsx('flex min-w-0 items-center gap-1.5 rounded-full bg-white py-1 pl-1', a.recognized ? 'pr-1' : 'pr-3', lift)}>
                      <Face id={who.id} src={who.src} size="h-6 w-6" />
                      <Icon className="h-3.5 w-3.5 shrink-0 text-sp-ink" />
                      <span className="min-w-0 truncate text-[11px] leading-tight">
                        <b className="font-bold">{a.name}</b> {a.action}
                      </span>
                      {a.recognized && (
                        <span className="shrink-0">
                          <Recognized compact />
                        </span>
                      )}
                    </li>
                  )
                })}
              </ul>
            </div>
          </div>
        </div>
      </div>
      <figcaption className="mt-4 text-center">
        <span data-testid="hero-scene-description" className="sr-only">
          {p.description}
        </span>
        <span data-testid="hero-caption" className="block font-sp-display text-[1.02rem] font-extrabold text-sp-bg">
          {split.caption}
        </span>
        <span data-testid="hero-illustrative" className="mt-1 block text-[12px] leading-snug text-sp-muted-on-dark">
          {split.note}
        </span>
      </figcaption>
    </figure>
  )
}
