import { Fragment, type ReactNode } from 'react'
import { Link } from 'react-router-dom'

/**
 * SP-PRODUCT-005 B3.5 (sequenced_mentions): @handles in member text as links to the member's profile. A handle is read
 * with the server's rule (ops.mention_handles): @ at the start or after a character that is not a letter, digit or
 * underscore (so name@example.com is not one), 3 to 30 letters, digits or underscores, not running on. The text is
 * never treated as HTML. Whether the member exists or may be seen is the profile page's to decide, as for any link.
 */
const MENTION_RE = /(^|[^a-z0-9_])@([a-z0-9_]{3,30})(?![a-z0-9_])/gi

export function splitMentions(text: string): Array<{ text: string; handle?: string }> {
  const out: Array<{ text: string; handle?: string }> = []
  let last = 0
  for (const m of text.matchAll(MENTION_RE)) {
    const start = (m.index ?? 0) + m[1].length
    if (start > last) out.push({ text: text.slice(last, start) })
    out.push({ text: `@${m[2]}`, handle: m[2].toLowerCase() })
    last = start + 1 + m[2].length
  }
  if (last < text.length) out.push({ text: text.slice(last) })
  return out
}

export function MentionText({ text }: { text: string }): ReactNode {
  return splitMentions(text).map((p, i) =>
    p.handle ? (
      <Link
        key={i}
        to={`/app/u/${p.handle}`}
        className="underline underline-offset-2"
        onClick={(e) => e.stopPropagation()}
        data-testid="mention-link"
      >
        {p.text}
      </Link>
    ) : (
      <Fragment key={i}>{p.text}</Fragment>
    ),
  )
}
