import clsx from 'clsx'
import { Link } from 'react-router-dom'
import { Eye } from 'lucide-react'
import { STAGING_PREVIEW_BUILD } from '../build-flags'
import { SPLIT_EXAMPLE_KEYS, SPLIT_EXAMPLE_LABELS, type SplitExampleKey } from './splitJourneyFixtures'

/**
 * SP-PRODUCT-005 UI corrections (founder, Dec 19): the Staging-only sample preview of the revised My Split, so the
 * founder can review it visually while the economic activation stays on hold. Shown only:
 *   - in a Staging build (STAGING_PREVIEW_BUILD: a non-Production full app build pointing at the staging Supabase
 *     project, decided when the app is built, scripts/staging-preview.mjs). In a Production build every function here
 *     returns nothing and the code is removed from the bundle; scripts/check-member-app-bundle.mjs refuses a Production
 *     bundle that carries the marker below;
 *   - while the revised engine is NOT in force for the member (the live path, live_points on with the revised engine,
 *     is never replaced by sample data);
 *   - when asked for: the "Preview the new My Split" link, which opens /app/split?preview=<example>. The query alone
 *     does nothing outside a Staging build.
 * The sample data are the three examples in splitJourneyFixtures.ts (new, progressing, established), never a member's
 * own figures, under a persistent banner.
 */
export const PREVIEW_MARKER = 'splitpost-staging-sample-preview'
export const PREVIEW_BANNER = 'Preview with sample data. Not your points. Simulated, no cash value.'
export const PREVIEW_LINK = 'Preview the new My Split'

/** The example the address asks for (?preview=new|progressing|established), only in a Staging build; null otherwise. */
export function previewExampleFrom(search: string): SplitExampleKey | null {
  if (!STAGING_PREVIEW_BUILD) return null
  const v = new URLSearchParams(search).get('preview')
  return v && (SPLIT_EXAMPLE_KEYS as string[]).includes(v) ? (v as SplitExampleKey) : null
}

/** On the member's own My Split (Staging build, revised engine not in force): the way into the preview. */
export function SplitPreviewLink() {
  if (!STAGING_PREVIEW_BUILD) return null
  return (
    <Link
      to="/app/split?preview=progressing"
      className="flex min-h-12 items-center gap-3 rounded-[18px] border border-dashed border-brand-300 bg-card px-3.5 py-2.5 text-left hover:bg-ink-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-500"
      data-testid="split-preview-link"
      data-preview={PREVIEW_MARKER}
    >
      <Eye className="size-5 shrink-0 text-brand-700" aria-hidden="true" />
      <span className="grid min-w-0 flex-1 gap-0.5">
        <span className="text-body font-semibold text-ink-900">{PREVIEW_LINK}</span>
        <span className="text-meta text-ink-600">Staging only: the revised My Split with sample data.</span>
      </span>
    </Link>
  )
}

/** The persistent banner and the example chooser at the top of the preview. */
export function SplitPreviewBanner({ current }: { current: SplitExampleKey }) {
  if (!STAGING_PREVIEW_BUILD) return null
  return (
    <div
      className="sticky top-2 z-30 grid gap-2 rounded-[18px] border border-spark-300 bg-spark-100 px-3.5 py-2.5 text-spark-700 shadow-sm"
      role="note"
      data-testid="split-preview-banner"
      data-preview={PREVIEW_MARKER}
      data-example={current}
    >
      <p className="m-0 text-meta font-semibold leading-snug">{PREVIEW_BANNER}</p>
      <nav aria-label="Sample examples" className="flex flex-wrap items-center gap-1.5">
        {SPLIT_EXAMPLE_KEYS.map((k) => (
          <Link
            key={k}
            to={`/app/split?preview=${k}`}
            replace
            aria-current={k === current ? 'page' : undefined}
            className={clsx(
              'inline-flex min-h-11 items-center rounded-full px-3 text-caption font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-500',
              // Theme-safe pairs (legible in light and dark): the chosen example filled in brand, the others on the card colour.
              k === current ? 'bg-brand-600 text-white' : 'border border-hairline bg-card text-ink-900 hover:bg-ink-50',
            )}
            data-testid="split-preview-example"
            data-example={k}
          >
            {SPLIT_EXAMPLE_LABELS[k]}
          </Link>
        ))}
        <Link to="/app/split" className="inline-flex min-h-11 items-center px-2 text-caption font-semibold text-spark-700 underline" data-testid="split-preview-exit">
          Back to my points
        </Link>
      </nav>
    </div>
  )
}
