/**
 * v8.3 (founder, Dec 26: a video with no poster showed only the navy placeholder): a video's own frame as its default
 * thumbnail. Used only for a video post without a poster (its media says none, or its signed links carry none). The
 * signed video link with a `#t=0.5` fragment, muted, inline, metadata only: the browser reads the start of the file to
 * draw that frame. Nothing plays (no autoplay, no controls), there is no sound, it is never focusable or announced, and
 * it is never a view (no view observer, nothing reported). A failed link goes to the caller's broken-media handling.
 */
export function VideoFrame({ src, onError, className, testId = 'v8-video-frame' }: { src: string; onError?: () => void; className?: string; testId?: string }) {
  return (
    <video
      src={`${src}#t=0.5`}
      muted
      playsInline
      preload="metadata"
      tabIndex={-1}
      aria-hidden="true"
      disablePictureInPicture
      className={className}
      onError={onError}
      data-testid={testId}
    />
  )
}
