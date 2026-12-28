import { useId, useState } from 'react'
import { Link } from 'react-router-dom'
import { ChevronDown, SlidersHorizontal, UserPlus } from 'lucide-react'
import { MemberAvatar } from './components'
import { useKeptScrollX } from './navigation'
import { useCliqueLimit } from './cliqueLimit'
import { SAMPLE_LABEL_SUFFIX } from './sampleCreators'
import { latestPostTime, type StripMember } from './ux13Layout'

/**
 * Premium redesign, PR B (design_v3; the founder's own Clique concept, Dec 24, 2026): Home's "Your Clique" as one card
 * on the page ground. A header line ("Your Clique" and a muted "N new posts") with a chevron that folds and opens it;
 * open by default, a row of large circular pictures inside the same card, each with the first name beneath and a small
 * cobalt dot (ringed in the card's colour) on the circle's edge while that person has new posts; Manage Clique last.
 * Each picture opens catch-up as before; Manage Clique opens the existing Clique management. Only while design_v3 is on.
 */

/** "9+" above nine (the server caps counts at 10, meaning more than 9). */
const capped = (n: number) => (n > 9 ? '9+' : String(n))

/** What a member is called to assistive technology: the full name, the sample label, and whether there is something new. */
export function cliqueMemberLabel(c: StripMember, samples: ReadonlySet<string>): string {
  const count = c.unseenCount > 9 ? 'more than 9' : String(c.unseenCount)
  return `${c.displayName}${samples.has(c.id) ? SAMPLE_LABEL_SUFFIX : ''}${c.unseenCount > 0 ? ` has ${count} new ${c.unseenCount === 1 ? 'post' : 'posts'}` : ' has nothing new'}`
}

/**
 * The header's muted line: how many new posts across the Clique (the server's unseen counts, which are not limited to
 * today, so it never says "today"), or caught up.
 */
export function cliqueSummary(members: readonly Pick<StripMember, 'unseenCount'>[]): string {
  if (members.length === 0) return 'Add the creators you never want to miss'
  const total = members.reduce((n, m) => n + Math.max(0, m.unseenCount), 0)
  return total > 0 ? `${capped(total)} new ${total === 1 ? 'post' : 'posts'}` : 'You’re all caught up'
}

export function CliqueCard({ members, samples, defaultOpen = true }: { members: StripMember[]; samples: ReadonlySet<string>; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen)
  const listId = useId()
  const row = useKeptScrollX<HTMLUListElement>('clique-strip', open)
  const limit = useCliqueLimit()
  const full = !!limit && members.length >= limit
  const total = members.reduce((n, m) => n + Math.max(0, m.unseenCount), 0)
  const said = `Your Clique, ${members.length} ${members.length === 1 ? 'creator' : 'creators'}, ${
    total > 0 ? `${total > 9 ? 'more than 9' : total} new ${total === 1 ? 'post' : 'posts'}` : members.length === 0 ? 'no one yet' : 'all caught up'
  }`
  return (
    <section className="sp3-clique" aria-label="Your Clique" data-testid="clique-card" data-open={open ? 'true' : 'false'} data-tour="clique-row">
      <button type="button" className="sp3-clique-head" aria-expanded={open} aria-controls={listId} aria-label={said} onClick={() => setOpen((o) => !o)} data-testid="clique-card-toggle">
        <span className="sp3-clique-title" aria-hidden="true">
          <b>Your Clique</b>
          <span data-testid="clique-card-summary">{cliqueSummary(members)}</span>
        </span>
        <ChevronDown className="sp3-chevron" aria-hidden="true" />
      </button>
      <div id={listId} hidden={!open} data-testid="clique-card-open">
        {open && (
          <section aria-label="Your Clique members" data-testid="clique-row" data-design="v3">
            <ul ref={row} className="sp3-clique-row" data-testid="clique-strip">
              {members.map((c) => {
                const fresh = c.unseenCount > 0
                const latest = latestPostTime(c)
                return (
                  <li key={c.id}>
                    <Link
                      to={`/app/catch-up/${c.username}`}
                      title={c.displayName}
                      className="sp3-clique-tile"
                      data-unseen={fresh ? 'true' : 'false'}
                      data-latest={Number.isFinite(latest) ? new Date(latest).toISOString() : ''}
                      data-testid="clique-portrait"
                    >
                      <span className="sp3-clique-pic" aria-hidden="true">
                        <MemberAvatar member={c} size={68} ring="none" />
                        {fresh && <span className="sp3-clique-dot" data-testid="unseen-dot" />}
                      </span>
                      <span className="sp3-clique-name" aria-hidden="true">
                        {c.displayName.split(/\s+/)[0]}
                      </span>
                      <span className="sr-only">{cliqueMemberLabel(c, samples)}</span>
                    </Link>
                  </li>
                )
              })}
              {members.length === 0 && (
                <li className="sp3-clique-hint" data-testid="clique-hint">
                  Your Clique is the few creators you never want to miss. Add them from any profile.
                </li>
              )}
              <li>
                <Link to="/app/clique" className="sp3-clique-tile" data-testid="clique-manage" data-full={full ? 'true' : 'false'}>
                  <span className="sp3-clique-pic sp3-clique-manage" aria-hidden="true">
                    {members.length === 0 ? <UserPlus data-testid="clique-manage-icon" /> : <SlidersHorizontal data-testid="clique-manage-icon" />}
                  </span>
                  <span className="sp3-clique-name">{members.length === 0 ? 'Add to Clique' : 'Manage Clique'}</span>
                </Link>
              </li>
            </ul>
          </section>
        )}
      </div>
    </section>
  )
}
