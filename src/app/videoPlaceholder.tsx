import { Play } from 'lucide-react'

/**
 * SP-PRODUCT-007 (Porcelain, thumbnails): the branded stand-in for a video with no poster yet, or whose poster can't
 * load. Midnight to cobalt with a seafoam play disc, so a video tile never reads as empty. It reads no file: nothing
 * plays, nothing is fetched, no view is counted.
 */
export function VideoPlaceholder({ testId = 'video-placeholder' }: { testId?: string }) {
  return (
    <span className="absolute inset-0 grid place-items-center bg-linear-to-br from-brand-700 to-brand-900" aria-hidden="true" data-testid={testId}>
      <span className="grid size-12 place-items-center rounded-full bg-accent-2 text-on-accent-2 shadow-sm ring-4 ring-white/15">
        <Play className="ml-0.5 size-5 fill-current" strokeWidth={2} />
      </span>
    </span>
  )
}
