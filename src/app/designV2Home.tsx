import { Link } from 'react-router-dom'
import { MemberAvatar } from './components'
import { SAMPLE_LABEL_SUFFIX } from './sampleCreators'
import type { StripMember } from './ux13Layout'

/** "9+" above nine; the server caps counts at 10 (meaning more than 9). */
const badge = (n: number) => (n > 9 ? '9+' : String(n))

/**
 * SP-PRODUCT-004 Phase 2 (design_v2), the approved Home concept: "My Clique" continues the cobalt header, with Edit
 * on the right and each Clique member as a large picture in a seafoam ring, a seafoam count when they have unseen
 * posts. The same members, the same order and the same catch-up links as the Clique row it replaces; only the look
 * changes. With an empty Clique, a line saying what the Clique is and Add.
 */
export function CliqueBand({ clique, samples }: { clique: StripMember[]; samples: ReadonlySet<string> }) {
  const empty = clique.length === 0
  return (
    <section
      aria-labelledby="clique-band-title"
      className="-mx-3 -mt-3 mb-3 rounded-b-[24px] bg-brand-600 px-4 pb-4 pt-1 text-paper sm:mx-0 sm:mt-0 sm:rounded-[24px] sm:pt-4"
      data-testid="clique-row"
      data-tour="clique-row"
      data-layout="v2"
    >
      <div className="flex items-center justify-between gap-3">
        <h2 id="clique-band-title" className="font-display text-title font-extrabold tracking-[-0.02em]">
          My Clique
        </h2>
        <Link
          to="/app/clique"
          className="-mr-2 rounded-full px-2 py-1 text-body font-bold text-paper transition-colors hover:bg-white/12 focus-visible:outline-white"
          data-testid="clique-edit"
        >
          {empty ? 'Add' : 'Edit'}
          <span className="sr-only">{empty ? ' to Clique' : ' Clique'}</span>
        </Link>
      </div>
      {empty ? (
        <p className="mt-1.5 max-w-[34ch] text-meta leading-[1.45] text-sp-muted-on-dark" data-testid="clique-hint">
          Your Clique is the few creators you never want to miss. Add them from any profile.
        </p>
      ) : (
        <ul className="no-scrollbar -mx-4 mt-2.5 flex snap-x gap-3 overflow-x-auto px-4 py-1 [scrollbar-width:none]">
          {clique.map((c) => {
            const fresh = c.unseenCount > 0
            const count = c.unseenCount > 9 ? 'more than 9' : String(c.unseenCount)
            return (
              <li key={c.id} className="shrink-0 snap-start">
                <Link
                  to={`/app/catch-up/${c.username}`}
                  data-unseen={fresh ? 'true' : 'false'}
                  title={c.displayName}
                  className="relative block rounded-full focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white"
                  data-testid="clique-ring"
                >
                  <MemberAvatar member={c} size={60} ring="clique" />
                  {fresh && (
                    <span
                      aria-hidden="true"
                      data-testid="unseen-badge"
                      className="absolute -right-1 -top-1 grid h-5 min-w-5 place-items-center rounded-full bg-sp-secondary px-1 text-caption font-bold leading-none text-sp-ink ring-2 ring-brand-600"
                    >
                      {badge(c.unseenCount)}
                    </span>
                  )}
                  <span className="sr-only">
                    {c.displayName}
                    {samples.has(c.id) ? SAMPLE_LABEL_SUFFIX : ''}
                    {fresh ? ` has ${count} new ${c.unseenCount === 1 ? 'post' : 'posts'}` : ' has nothing new'}
                  </span>
                </Link>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
