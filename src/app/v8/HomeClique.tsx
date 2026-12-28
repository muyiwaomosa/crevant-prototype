import { useCallback, useEffect, useId, useRef, useState, type CSSProperties } from 'react'
import { Link } from 'react-router-dom'
import { useAvatarUrl } from '../avatars'
import { MemberAvatar } from '../components'
import { useCliqueLimit } from '../cliqueLimit'
import { cliqueMemberLabel } from '../designV3Clique'
import { setCompact } from '../designV3'
import { useKeptScrollX } from '../navigation'
import { latestPostTime, type StripMember } from '../ux13Layout'
import { V8_LIGHT_BLOCKS, useV8Field, type V8Skin } from '../v8Colour'
import { V8Icon, firstOf, useV8Skin } from './homeShared'

/**
 * v8 Home (design_v3), Your Clique: "Your Clique" with how many new posts, then a row of large circles (v8.2, founder:
 * "the same size but use circle instead": the member's picture in a 104px circle with a coloured ring, the new-post
 * count on a navy dot at its edge, the first name under it), Add (or Manage, once the Clique is full) last. Each tile opens that person's new posts (catch-up, as before: founder decision
 * 4). Light: the rings rotate the palette; Dark: each ring is sampled from the person's own picture.
 *
 * v8.1 (founder: "the collapsible Clique was removed"), as the approved prototype:
 * - At the top, the header has a fold control: the member can fold the row away (the faces stay in the header) and
 *   open it again; the choice is kept for the session (sessionStorage, this tab only).
 * - Once the row has scrolled under the header it folds into a capsule under the header (four faces, "Your Clique",
 *   the count, a chevron). Tapping the capsule drops the circles open IN PLACE under it as a panel (no jump to
 *   the top), the chevron turning up; tapping it again, Escape, a tap outside, or scrolling folds it. Scrolling back
 *   to the top unfolds the row itself.
 * Smooth with a spring, instant with reduced motion; the capsule and the fold control say whether they are open
 * (aria-expanded) and which list they open (aria-controls); focus never stays inside a panel that closed.
 */

/** "9+" above nine (the server caps counts at 10, meaning more than 9). */
const capped = (n: number) => (n > 9 ? '9+' : String(n))

/** The section's line: "N new posts" (never "today": the server's counts are not limited to today). */
export function cliqueKicker(members: readonly Pick<StripMember, 'unseenCount'>[]): string | null {
  const total = members.reduce((n, m) => n + Math.max(0, m.unseenCount), 0)
  if (members.length === 0) return null
  return total > 0 ? `${capped(total)} new ${total === 1 ? 'post' : 'posts'}` : 'You’re all caught up'
}

/** How the folded capsule is named: "Your Clique, 3 new posts. Show Clique" ("Hide Clique" while its panel is open). */
export function capsuleLabel(members: readonly Pick<StripMember, 'unseenCount'>[], open = false): string {
  const total = members.reduce((n, m) => n + Math.max(0, m.unseenCount), 0)
  const said = total > 9 ? 'more than 9' : String(total)
  return `Your Clique, ${total > 0 ? `${said} new ${total === 1 ? 'post' : 'posts'}` : 'all caught up'}. ${open ? 'Hide' : 'Show'} Clique`
}

/** How far past the top the row must be (under the header) before it folds. */
const FOLD_SLACK = 70
/** How far the page may move while the dropped panel is open before scrolling folds it (a finger's jitter is not a scroll). */
const SCROLL_CLOSES = 24
/** The session's choice to keep the row folded at the top (this tab only). */
export const CLIQUE_FOLDED_KEY = 'splitpost.v8.clique-folded'

function readFolded(): boolean {
  try {
    return window.sessionStorage.getItem(CLIQUE_FOLDED_KEY) === '1'
  } catch {
    return false
  }
}
function writeFolded(on: boolean) {
  try {
    if (on) window.sessionStorage.setItem(CLIQUE_FOLDED_KEY, '1')
    else window.sessionStorage.removeItem(CLIQUE_FOLDED_KEY)
  } catch {
    // Private mode: the choice lasts as long as the page.
  }
}

export function V8HomeClique({ members, samples }: { members: StripMember[]; samples: ReadonlySet<string> }) {
  const skin = useV8Skin()
  const section = useRef<HTMLElement>(null)
  const row = useKeptScrollX<HTMLUListElement>('clique-strip', true)
  const capsule = useRef<HTMLButtonElement>(null)
  const layer = useRef<HTMLDivElement>(null)
  const limit = useCliqueLimit()
  const full = !!limit && members.length >= limit
  const [folded, setFolded] = useState(false)
  // The panel dropped open from the capsule (only while folded), and where the page was when it opened.
  const [open, setOpen] = useState(false)
  const openedAt = useRef(0)
  // The member's own fold at the top, kept for the session.
  const [collapsed, setCollapsed] = useState(readFolded)
  const [box, setBox] = useState<{ top: number; left: number; width: number } | null>(null)
  const rowId = useId()
  const panelId = useId()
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
  // Closing the dropped panel: focus goes back to the capsule if it was inside the panel (never lost on the page).
  const close = useCallback((refocus: boolean) => {
    setOpen(false)
    const active = document.activeElement
    if (refocus || (active instanceof HTMLElement && layer.current?.contains(active) && active !== capsule.current)) capsule.current?.focus({ preventScroll: true })
  }, [])
  // Unfolded at the top: there is no capsule, so no panel.
  useEffect(() => {
    if (!folded && open) setOpen(false)
  }, [folded, open])
  // While the panel is open: scrolling (past a jitter), Escape and a tap outside fold it.
  useEffect(() => {
    if (!open) return
    const onScroll = () => {
      if (Math.abs(window.scrollY - openedAt.current) > SCROLL_CLOSES) close(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        close(true)
      }
    }
    const onDown = (e: PointerEvent) => {
      if (layer.current && e.target instanceof Node && !layer.current.contains(e.target)) close(false)
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    document.addEventListener('keydown', onKey)
    document.addEventListener('pointerdown', onDown)
    return () => {
      window.removeEventListener('scroll', onScroll)
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('pointerdown', onDown)
    }
  }, [open, close])
  const toggleOpen = () => {
    if (open) return close(false)
    openedAt.current = window.scrollY
    setOpen(true)
  }
  const toggleCollapsed = () => {
    const next = !collapsed
    setCollapsed(next)
    writeFolded(next)
  }
  const kicker = cliqueKicker(members)
  const faces = members.slice(0, 4)
  const capStyle = box ? ({ '--v8h-cap-top': `${box.top}px`, '--v8h-cap-left': `${box.left}px`, '--v8h-cap-width': `${box.width}px` } as CSSProperties) : undefined
  const tiles = (where: 'row' | 'panel') => (
    <>
      {members.map((c, i) => (
        <li key={c.id}>
          <CliqueTile member={c} index={i} skin={skin} label={cliqueMemberLabel(c, samples)} where={where} />
        </li>
      ))}
      {members.length === 0 && (
        <li className="v8h-cq-hint" data-testid="clique-hint">
          Your Clique is the few creators you never want to miss. Add them from any profile.
        </li>
      )}
      <li>
        <Link
          to="/app/clique"
          className="v8h-cq-tile v8h-cq-add v8-press"
          aria-label={full ? 'Manage Clique' : 'Add to Clique'}
          data-testid={where === 'row' ? 'clique-manage' : 'clique-panel-manage'}
          data-full={full ? 'true' : 'false'}
        >
          <span className="v8h-cq-disc v8h-cq-add-disc" aria-hidden="true">
            <span className="v8h-cq-add-icon">
              <V8Icon name="plus" size={24} stroke={2.4} />
            </span>
          </span>
          <span className="v8h-cq-n" aria-hidden="true">
            <b>{full ? 'Manage' : 'Add'}</b>
          </span>
        </Link>
      </li>
    </>
  )
  const shut = collapsed && members.length > 0
  return (
    <>
      <section
        ref={section}
        className="v8h-cq"
        aria-labelledby="v8h-cq-title"
        data-testid="clique-card"
        data-design="v8"
        data-folded={folded ? 'true' : 'false'}
        data-collapsed={shut ? 'true' : 'false'}
        data-tour="clique-row"
      >
        <div className="v8-sh v8h-cq-head">
          <h2 id="v8h-cq-title" className="v8-sh-title">
            Your Clique
          </h2>
          <span className="v8h-cq-end">
            {shut && (
              <span className="v8h-cap-faces v8h-cq-faces" aria-hidden="true" data-testid="clique-folded-faces">
                {faces.slice(0, 3).map((c, i) => (
                  <span key={c.id} className="v8h-cq-face" style={{ '--i': i } as CSSProperties}>
                    <MemberAvatar member={c} size={28} ring="none" />
                  </span>
                ))}
              </span>
            )}
            {kicker && (
              <span className="v8-sh-kick" data-testid="clique-card-summary" data-new={total > 0 ? 'true' : 'false'}>
                {total > 0 && <i aria-hidden="true" className="v8h-kick-dot" />}
                {shut && total > 0 ? (
                  <>
                    <span aria-hidden="true">{capped(total)} new</span>
                    <span className="sr-only">{kicker}</span>
                  </>
                ) : (
                  kicker
                )}
              </span>
            )}
            {members.length > 0 && (
              <button
                type="button"
                className="v8h-cq-toggle v8-press"
                aria-expanded={!shut}
                aria-controls={rowId}
                aria-label={shut ? 'Show Your Clique' : 'Fold Your Clique'}
                title={shut ? 'Show Your Clique' : 'Fold Your Clique'}
                onClick={toggleCollapsed}
                data-testid="clique-collapse"
              >
                <V8Icon name="chev" size={18} stroke={2.4} />
              </button>
            )}
          </span>
        </div>
        <section aria-label="Your Clique members" data-testid="clique-row" data-design="v8" id={rowId} hidden={shut || undefined}>
          <ul ref={row} className="v8h-cq-row" data-testid="clique-strip">
            {tiles('row')}
          </ul>
        </section>
      </section>
      {members.length > 0 && (
        <div
          ref={layer}
          className="v8h-cap-layer"
          data-folded={folded ? 'true' : 'false'}
          data-open={folded && open ? 'true' : 'false'}
          style={capStyle}
          aria-hidden={folded ? undefined : true}
          data-testid="clique-fold"
        >
          <div className="v8h-cap-band" aria-hidden="true" />
          <button
            ref={capsule}
            type="button"
            className="v8h-cap"
            onClick={toggleOpen}
            aria-label={capsuleLabel(members, folded && open)}
            aria-expanded={folded && open}
            aria-controls={panelId}
            tabIndex={folded ? 0 : -1}
            data-testid="clique-capsule-v8"
          >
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
          <section id={panelId} className="v8h-cap-panel" aria-label="Your Clique members" hidden={!(folded && open) || undefined} data-testid="clique-panel">
            {folded && open && (
              <ul className="v8h-cq-row" data-testid="clique-panel-strip">
                {tiles('panel')}
              </ul>
            )}
          </section>
        </div>
      )}
    </>
  )
}

/** Light: cobalt, coral, saffron, seafoam, violet in turn (the prototype's Clique). */
export function lightRing(index: number): string {
  return V8_LIGHT_BLOCKS[((index % V8_LIGHT_BLOCKS.length) + V8_LIGHT_BLOCKS.length) % V8_LIGHT_BLOCKS.length].field
}

function CliqueTile({ member: c, index, skin, label, where = 'row' }: { member: StripMember; index: number; skin: V8Skin; label: string; where?: 'row' | 'panel' }) {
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
      data-testid={where === 'row' ? 'clique-portrait' : 'clique-panel-portrait'}
    >
      <span className="v8h-cq-disc" aria-hidden="true">
        {url ? (
          <img src={url} alt="" loading="lazy" decoding="async" className="v8h-cq-pic" data-testid="clique-tile-picture" />
        ) : (
          <span className="v8h-cq-initials" data-testid="clique-tile-initials">
            {initials(c.displayName)}
          </span>
        )}
        {fresh && <em className="v8h-cq-badge" data-testid="unseen-badge">{capped(c.unseenCount)}</em>}
      </span>
      <span className="v8h-cq-n" aria-hidden="true">
        <b>{firstOf(c.displayName)}</b>
      </span>
      <span className="sr-only">{label}</span>
    </Link>
  )
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  return ((parts[0]?.[0] ?? '') + (parts.length > 1 ? (parts[parts.length - 1][0] ?? '') : '')).toUpperCase() || '?'
}
