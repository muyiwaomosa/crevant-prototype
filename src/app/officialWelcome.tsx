/**
 * The official welcome post's body. SP-UX-001 UX-01: the post shows its own
 * text, not the welcome cards (one welcome per account, before setup) and
 * not a tour button (one tour, offered once on Home and replayed from Help).
 * The post itself is unchanged: the same post, written once by
 * ops.setup_official_account, read here wherever it appears (the "From
 * Splitpost" slot on Home, the official profile, the post page).
 */
import { Link } from 'react-router-dom'

/** The welcome text ops.setup_official_account writes. Only ever true for the official account's posts (checked by the caller). */
export function isWelcomeText(body: string): boolean {
  return /^Welcome to Splitpost\. Here is how it works:/.test(body.trim())
}

/** Splits the welcome text into its principle lines ("Discover: ...") and the rest. */
export function welcomeParts(body: string): { intro: string[]; principles: Array<{ name: string; text: string }>; outro: string[] } {
  const intro: string[] = []
  const principles: Array<{ name: string; text: string }> = []
  const outro: string[] = []
  for (const line of body.split('\n').map((l) => l.trim()).filter(Boolean)) {
    const m = /^(Discover|Connect|Create|Contribute|Earn):\s*(.+)$/.exec(line)
    if (m) principles.push({ name: m[1], text: m[2] })
    else (principles.length === 0 ? intro : outro).push(line)
  }
  return { intro, principles, outro }
}

export function OfficialWelcomeBody({ body, postId }: { body: string; postId?: string }) {
  const { intro, principles, outro } = welcomeParts(body)
  return (
    <div className="px-4 sm:px-5" data-testid="official-welcome-body">
      {intro.map((line) => (
        <p key={line} className="text-body font-semibold leading-relaxed text-ink-900">
          {line}
        </p>
      ))}
      {principles.length > 0 && (
        <dl className="mt-3 divide-y divide-hairline overflow-hidden rounded-media bg-paper ring-1 ring-hairline">
          {principles.map((p) => (
            <div key={p.name} className="flex gap-3 px-3.5 py-2.5">
              <dt className="w-[84px] shrink-0 font-display text-body font-bold text-brand-700">{p.name}</dt>
              <dd className="min-w-0 text-body leading-snug text-ink-800">{p.text}</dd>
            </div>
          ))}
        </dl>
      )}
      {outro.map((line) => (
        <p key={line} className="mt-3 text-meta leading-relaxed text-ink-600">
          {line}
        </p>
      ))}
      {postId && (
        <p className="mt-3">
          <Link to={`/app/post/${postId}`} className="text-meta font-semibold text-brand-700 underline underline-offset-2 hover:text-brand-800">
            Open the post
          </Link>
        </p>
      )}
    </div>
  )
}
