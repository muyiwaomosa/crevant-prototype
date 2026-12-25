import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { Link } from 'react-router-dom'
import { useAvatarUrl } from '../avatars'
import { MemberAvatar } from '../components'
import { useCliqueLimit } from '../cliqueLimit'
import { cliqueMemberLabel } from '../designV3Clique'
import { setCompact } from '../designV3'
import { useKeptScrollX } from '../navigation'
import { latestPostTime, type StripMember } from '../ux13Layout'
import { V8_LIGHT_BLOCKS, useV8Field, type V8Skin } from '../v8Colour'
import { V8Icon, firstOf, reducedMotion, useV8Skin } from './homeShared'

/**
 * v8 Home (design_v3), Your Clique: "Your Clique" with how many new posts, then a row of tall portrait tiles (the
 * member's picture, a coloured ring, the first name on a white chip and the new-post count on a navy dot), Add (or
 * Manage, once the Clique is full) last. Each tile opens that person's new posts (catch-up, as before: founder decision
 * 4). Once the row has scrolled under the header it folds into a capsule under the header (four faces, "Your Clique",
 * the count, a chevron); tapping the capsule, or scrolling back to the top, unfolds it. Light: the rings rotate the
 * palette; Dark: each ring is sampled from the person's own picture.
 */

/** "9+" above nine (the server caps counts at 10, meaning more than 9). */
const capped = (n: number) => (n > 9 ? '9+' : String(n))

/** The section's line: "N new posts" (never "today": the server's counts are not limited to today). */
export function cliqueKicker(members: readonly Pick<StripMember, 'unseenCount'>[]): string | null {
  const total = members.reduce((n, m) => n + Math.max(0, m.unseenCount), 0)
  if (members.length === 0) return null
  return total > 0 ? `${capped(total)} new ${total === 1 ? 'post' : 'posts'}` : 'You’re all caught up'
}

/** How the folded capsule is named: "Your Clique, 3 new posts. Show Clique". */
export function capsuleLabel(members: readonly Pick<StripMember, 'unseenCount'>[]): string {
  const total = members.reduce((n, m) => n + Math.max(0, m.unseenCount), 0)
  const said = total > 9 ? 'more than 9' : String(total)
  return `Your Clique, ${total > 0 ? `${said} new ${total === 1 ? 'post' : 'posts'}` : 'all caught up'}. Show Clique`
}

/** How far past the top the row must be (under the header) before it folds. */
const FOLD_SLACK = 70

export function V8HomeClique({ members, samples }: { members: StripMember[]; samples: ReadonlySet<string> }) {
  const skin = useV8Skin()
  const section = useRef<HTMLElement>(null)
  const row = useKeptScrollX<HTMLUListElement>('clique-strip', true)
  const limit = useCliqueLimit()
  const full = !!limit && members.length >= limit
  const [folded, setFolded] = useState(false)
  const [box, setBox] = useState<{ top: number; left: number; width: number } | null>(null)
  const total = members.reduce((n, m) => n + Math.max(0, m.unseenCount), 0)
  // The fold: on scroll, whether the row has gone under the header (the header lifts with a hairline once anything
  // has scrolled under it). Measured each frame at most; nothing is stored.
  useEffect(() => {
    let frame = 0
    const measure = () => {
      frame = 0
      const el = section.current
      if (!el) return
      const header = document.querySelector('[data-testid="member-header"]')
      const top = header ? header.getBoundingClientRect().bottom : 0
      const r = el.getBoundingClientRect()
      const next = members.length > 0 && window.scrollY > 0 && r.bottom < top + FOLD_SLACK
      setFolded(next)
      setCompact(window.scrollY > 6)
      if (next) setBox({ top: Math.max(0, Math.round(top)), left: Math.round(r.left), width: Math.round(r.width) })
    }
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(measure)
    }
    measure()
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', onScroll)
    return () => {
      if (frame) cancelAnimationFrame(frame)
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('resize', onScroll)
      setCompact(false)
    }
  }, [members.length])
  const unfold = () => window.scrollTo({ top: 0, behavior: reducedMotion() ? 'auto' : 'smooth' })
  const kicker = cliqueKicker(members)
  const faces = members.slice(0, 4)
  const capStyle = box ? ({ '--v8h-cap-top': `${box.top}px`, '--v8h-cap-left': `${box.left}px`, '--v8h-cap-width': `${box.width}px` } as CSSProperties) : undefined
  return (
    <>
      <section ref={section} className="v8h-cq" aria-labelledby="v8h-cq-title" data-testid="clique-card" data-design="v8" data-folded={folded ? 'true' : 'false'} data-tour="clique-row">
        <div className="v8-sh v8h-cq-head">
          <h2 id="v8h-cq-title" className="v8-sh-title">
            Your Clique
          </h2>
          {kicker && (
            <span className="v8-sh-kick" data-testid="clique-card-summary" data-new={total > 0 ? 'true' : 'false'}>
              {total > 0 && <i aria-hidden="true" className="v8h-kick-dot" />}
              {kicker}
            </span>
          )}
        </div>
        <section aria-label="Your Clique members" data-testid="clique-row" data-design="v8">
          <ul ref={row} className="v8h-cq-row" data-testid="clique-strip">
            {members.map((c, i) => (
              <li key={c.id}>
                <CliqueTile member={c} index={i} skin={skin} label={cliqueMemberLabel(c, samples)} />
              </li>
            ))}
            {members.length === 0 && (
              <li className="v8h-cq-hint" data-testid="clique-hint">
                Your Clique is the few creators you never want to miss. Add them from any profile.
              </li>
            )}
            <li>
              <Link to="/app/clique" className="v8h-cq-tile v8h-cq-add v8-press" aria-label={full ? 'Manage Clique' : 'Add to Clique'} data-testid="clique-manage" data-full={full ? 'true' : 'false'}>
                <span className="v8h-cq-add-icon" aria-hidden="true">
                  <V8Icon name="plus" size={24} stroke={2.4} />
                </span>
                <span aria-hidden="true">{full ? 'Manage' : 'Add'}</span>
              </Link>
            </li>
          </ul>
        </section>
      </section>
      {members.length > 0 && (
        <div className="v8h-cap-layer" data-folded={folded ? 'true' : 'false'} style={capStyle} aria-hidden={folded ? undefined : true} data-testid="clique-fold">
          <div className="v8h-cap-band" aria-hidden="true" />
          <button type="button" className="v8h-cap" onClick={unfold} aria-label={capsuleLabel(members)} tabIndex={folded ? 0 : -1} data-testid="clique-capsule-v8">
            <span className="v8h-cap-faces" aria-hidden="true">
              {faces.map((c, i) => (
                <span key={c.id} className="v8h-cap-face" style={{ '--i': i } as CSSProperties}>
                  <MemberAvatar member={c} size={36} ring="none" />
                </span>
              ))}
            </span>
            <b aria-hidden="true">Your Clique</b>
            {total > 0 && (
              <span className="v8h-cap-n" aria-hidden="true">
                · {capped(total)} new
              </span>
            )}
            <span className="v8h-cap-chev" aria-hidden="true">
              <V8Icon name="chev" size={18} stroke={2.2} />
            </span>
          </button>
        </div>
      )}
    </>
  )
}

/** Light: cobalt, coral, saffron, seafoam, violet in turn (the prototype's Clique). */
export function lightRing(index: number): string {
  return V8_LIGHT_BLOCKS[((index % V8_LIGHT_BLOCKS.length) + V8_LIGHT_BLOCKS.length) % V8_LIGHT_BLOCKS.length].field
}

function CliqueTile({ member: c, index, skin, label }: { member: StripMember; index: number; skin: V8Skin; label: string }) {
  const url = useAvatarUrl(c.id)
  const field = useV8Field({ id: url ? `avatar:${c.id}` : null, src: url, index, skin })
  const ring = skin === 'light' ? lightRing(index) : field.field
  const fresh = c.unseenCount > 0
  const latest = latestPostTime(c)
  return (
    <Link
      to={`/app/catch-up/${c.username}`}
      title={c.displayName}
      className="v8h-cq-tile v8-press"
      style={{ '--v8h-ring': ring, '--v8h-tile': field.field, '--v8h-tile-t': field.text } as CSSProperties}
      data-unseen={fresh ? 'true' : 'false'}
      data-latest={Number.isFinite(latest) ? new Date(latest).toISOString() : ''}
      data-testid="clique-portrait"
    >
      {url ? (
        <img src={url} alt="" aria-hidden="true" loading="lazy" decoding="async" className="v8h-cq-pic" data-testid="clique-tile-picture" />
      ) : (
        <span className="v8h-cq-initials" aria-hidden="true" data-testid="clique-tile-initials">
          {initials(c.displayName)}
        </span>
      )}
      <span className="v8h-cq-n" aria-hidden="true">
        <b>{firstOf(c.displayName)}</b>
        {fresh && <em data-testid="unseen-badge">{capped(c.unseenCount)}</em>}
      </span>
      <span className="sr-only">{label}</span>
    </Link>
  )
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  return ((parts[0]?.[0] ?? '') + (parts.length > 1 ? (parts[parts.length - 1][0] ?? '') : '')).toUpperCase() || '?'
}
