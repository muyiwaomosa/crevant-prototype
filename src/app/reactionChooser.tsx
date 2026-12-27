import clsx from 'clsx'
import { Link, useNavigate } from 'react-router-dom'
import { Plus } from 'lucide-react'
import type { Features, PostMedia } from './api'
import { useFeaturesState } from './onboarding'
import { takePath } from './reactions'
import { useVideoStatus } from './video'
import { startCameraRequest } from './reactionRecorder'

/**
 * SP-PRODUCT-004B (take_v2): React to this opens the reaction screen straight away (founder decision, Dec 16: no
 * chooser sheet), Record by default, with Record and Upload as compact options inside it (Create with
 * ?take=<post>&how=record|upload). Record is offered only where recording is (take_capture and live_camera, with video
 * posts open), Upload only where video posts are open. With take_v2 off, React to this is the link to today's reaction
 * screen, unchanged.
 *
 * Founder decision (Dec 27, "limit reactions to video"): a new reaction is a video, recorded now or chosen from the
 * library. Writing a reaction in words (and reacting with a photo) is no longer offered: quick words belong in
 * comments. So there is no Write way, and React is offered only while at least one video way is open (video posts on);
 * an old ?how=write link lands on the video choices. Existing written and photo reactions show exactly as before.
 */

export type ReactionHow = 'record' | 'upload'
export const isReactionHow = (v: string | null): v is ReactionHow => v === 'record' || v === 'upload'
export const reactionPath = (postId: string, how: ReactionHow) => `${takePath(postId)}&how=${how}`

/** Which ways to react are open now (each needs its switches; both need video posts open). */
export function reactionWays(f: Features | null | undefined, videosOpen: boolean): Record<ReactionHow, boolean> {
  return {
    record: f?.takeCapture === true && f?.liveCamera === true && videosOpen,
    upload: videosOpen,
  }
}

/** Whether a new reaction can be made at all: a reaction is a video, so at least one video way must be open. */
export const canReactWithVideo = (ways: Record<ReactionHow, boolean>) => ways.record || ways.upload

/**
 * Whether React is offered on a post now: only while video posts are open (every way to react is a video). Never a
 * React that opens on nothing.
 */
export function useVideoReactionsOpen(): boolean {
  return useVideoStatus()?.enabled === true
}

/** "video", "photo" or "post", for the words about the original. */
export function originalNoun(media: PostMedia | null | undefined): 'video' | 'photo' | 'post' {
  return media?.kind === 'video' ? 'video' : media?.kind === 'photo' ? 'photo' : 'post'
}
export const firstName = (displayName: string) => displayName.trim().split(/\s+/)[0] || displayName

const MODE_LABEL: Record<ReactionHow, string> = { record: 'Record', upload: 'Upload' }

/** Where React to this opens: Record where recording is open, otherwise Upload (a video from the library). */
export function defaultReactionHow(ways: Record<ReactionHow, boolean>): ReactionHow {
  return ways.record ? 'record' : 'upload'
}

/** Opens the reaction screen straight away (no chooser), in its default way. */
export function useOpenReaction() {
  const navigate = useNavigate()
  return (postId: string, ways: Record<ReactionHow, boolean>) => {
    const how = defaultReactionHow(ways)
    // The camera is asked for in this tap itself: browsers, iPhone Safari above all, show their prompt most reliably then.
    if (how === 'record') startCameraRequest()
    navigate(reactionPath(postId, how))
  }
}

/**
 * Record and Upload: compact options inside the reaction screen, the current one marked. Only the ways that are open
 * are offered; with one way, nothing is shown. `tone` is "media" over the camera, "page" elsewhere.
 */
export function ReactionModes({
  current,
  ways,
  onSwitch,
  tone,
  className,
}: {
  current: ReactionHow
  ways: Record<ReactionHow, boolean>
  onSwitch: (how: ReactionHow) => void
  tone: 'media' | 'page'
  className?: string
}) {
  const shown = (['record', 'upload'] as const).filter((h) => ways[h] || h === current)
  if (shown.length < 2) return null
  return (
    <div
      role="group"
      aria-label="Ways to react"
      className={clsx('mx-auto flex w-full max-w-xs gap-1 rounded-full p-1', tone === 'media' ? 'bg-scrim' : 'bg-surface-inset', className)}
      data-testid="reaction-modes"
      data-current={current}
    >
      {shown.map((h) => {
        const on = h === current
        return (
          <button
            key={h}
            type="button"
            aria-current={on ? 'true' : undefined}
            onClick={() => {
              if (!on) onSwitch(h)
            }}
            className={clsx(
              'min-h-11 flex-1 rounded-full px-3 text-meta font-bold transition-colors',
              tone === 'media'
                ? on
                  ? 'bg-on-media text-surface-media'
                  : 'text-on-media hover:bg-on-media/10'
                : on
                  ? 'bg-surface-card text-text-primary shadow-sm'
                  : 'text-text-secondary hover:text-text-primary',
            )}
            data-testid={`reaction-mode-${h}`}
          >
            {MODE_LABEL[h]}
          </button>
        )
      })}
    </div>
  )
}

/**
 * React to this on a card: with take_v2 on, a button that opens the reaction screen straight away (Record where it is
 * open); off, the link to today's reaction screen.
 */
export function ReactToThis({
  postId,
  authorName,
  media,
  className,
}: {
  postId: string
  authorName: string
  media: PostMedia | null | undefined
  className: string
}) {
  const f = useFeaturesState()
  const videos = useVideoStatus()?.enabled === true
  const openReaction = useOpenReaction()
  if (f?.takeV2 !== true)
    return (
      <Link to={takePath(postId)} className={className} data-testid="add-take">
        <Plus className="size-5" aria-hidden="true" /> React to this
      </Link>
    )
  return (
    <button
      type="button"
      onClick={() => openReaction(postId, reactionWays(f, videos))}
      aria-label={`React to this, ${authorName}'s ${originalNoun(media)}`}
      className={className}
      data-testid="add-take"
    >
      <Plus className="size-5" aria-hidden="true" /> React to this
    </button>
  )
}
