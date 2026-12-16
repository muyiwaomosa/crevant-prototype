import clsx from 'clsx'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ChevronRight, PenLine, Plus, Upload, Video } from 'lucide-react'
import { Sheet, buttonClass } from '../components/ui'
import type { Features, PostMedia } from './api'
import { useFeaturesState } from './onboarding'
import { takePath } from './reactions'
import { useVideoStatus } from './video'
import { startCameraRequest } from './reactionRecorder'

/**
 * SP-PRODUCT-004B (take_v2): React to this opens a bottom sheet with three plain choices, Record a reaction, Upload a
 * reaction and Write a reaction, then Cancel. Each choice opens the reaction screen for that way (Create with
 * ?take=<post>&how=record|upload|write). Record is offered only where recording is (take_capture and live_camera,
 * with video posts open), Upload only where video posts are open. With take_v2 off, React to this is the link to
 * today's reaction screen, unchanged.
 */

export type ReactionHow = 'record' | 'upload' | 'write'
export const isReactionHow = (v: string | null): v is ReactionHow => v === 'record' || v === 'upload' || v === 'write'
export const reactionPath = (postId: string, how: ReactionHow) => `${takePath(postId)}&how=${how}`

/** Which ways to react are open now (write always is; the others need their switches). */
export function reactionWays(f: Features | null | undefined, videosOpen: boolean): Record<ReactionHow, boolean> {
  return {
    record: f?.takeCapture === true && f?.liveCamera === true && videosOpen,
    upload: videosOpen,
    write: true,
  }
}

/** "video", "photo" or "post", for the words about the original. */
export function originalNoun(media: PostMedia | null | undefined): 'video' | 'photo' | 'post' {
  return media?.kind === 'video' ? 'video' : media?.kind === 'photo' ? 'photo' : 'post'
}
export const firstName = (displayName: string) => displayName.trim().split(/\s+/)[0] || displayName

export function ReactionChooser({
  open,
  onClose,
  postId,
  authorName,
  media,
  ways,
}: {
  open: boolean
  onClose: () => void
  postId: string
  authorName: string
  media: PostMedia | null | undefined
  ways: Record<ReactionHow, boolean>
}) {
  const navigate = useNavigate()
  const first = useRef<HTMLButtonElement>(null)
  const noun = originalNoun(media)
  const who = firstName(authorName)
  // Focus starts on the first choice (the sheet focuses itself as it opens, so this follows it).
  useEffect(() => {
    if (!open) return
    const t = setTimeout(() => first.current?.focus({ preventScroll: true }), 0)
    return () => clearTimeout(t)
  }, [open])
  const go = (how: ReactionHow) => {
    // The camera is asked for in this tap itself: browsers, iPhone Safari above all, show their prompt most reliably then.
    if (how === 'record') startCameraRequest()
    onClose()
    navigate(reactionPath(postId, how))
  }
  const rows: Array<{ how: ReactionHow; title: string; line: string; icon: ReactNode; tone: string }> = [
    {
      how: 'record',
      title: 'Record a reaction',
      line: noun === 'video' ? `Film yourself while ${who}'s video plays. Pause and carry on as often as you like.` : 'Film yourself reacting. Pause and carry on as often as you like.',
      icon: <Video className="size-6" aria-hidden="true" />,
      tone: 'bg-accent text-on-accent',
    },
    { how: 'upload', title: 'Upload a reaction', line: "Choose a video you've already made.", icon: <Upload className="size-6" aria-hidden="true" />, tone: 'bg-accent-2 text-on-accent-2' },
    { how: 'write', title: 'Write a reaction', line: 'Say it in words.', icon: <PenLine className="size-6" aria-hidden="true" />, tone: 'border border-border bg-surface-card text-accent' },
  ]
  const shown = rows.filter((r) => ways[r.how])
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={`React to ${who}'s ${noun}`}
      description={`${who}'s ${noun} stays theirs and is credited on your reaction.`}
      testId="reaction-chooser"
    >
      <div className="grid gap-2.5 pb-1">
        {shown.map((r, i) => (
          <button
            key={r.how}
            ref={i === 0 ? first : undefined}
            type="button"
            onClick={() => go(r.how)}
            aria-label={`${r.title}. ${r.line}`}
            className={clsx(
              'grid min-h-[76px] w-full grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3.5 rounded-media px-3.5 py-3 text-left',
              r.how === 'record' ? 'border-2 border-accent bg-surface-tint' : 'border border-transparent bg-surface-inset',
            )}
            data-testid={`reaction-choice-${r.how}`}
          >
            <span className={clsx('grid size-12 place-items-center rounded-2xl', r.tone)} aria-hidden="true">
              {r.icon}
            </span>
            <span className="min-w-0">
              <span className="block text-subhead font-bold text-text-primary">{r.title}</span>
              <span className="block text-meta text-text-secondary">{r.line}</span>
            </span>
            <ChevronRight className="size-5 text-text-secondary" aria-hidden="true" />
          </button>
        ))}
        <button type="button" onClick={onClose} className={clsx(buttonClass('ghost'), 'h-12 w-full')} data-testid="reaction-choice-cancel">
          Cancel
        </button>
      </div>
    </Sheet>
  )
}

/**
 * React to this on a card: with take_v2 on, a button that opens the chooser; off, the link to today's reaction screen.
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
  const [open, setOpen] = useState(false)
  if (f?.takeV2 !== true)
    return (
      <Link to={takePath(postId)} className={className} data-testid="add-take">
        <Plus className="size-5" aria-hidden="true" /> React to this
      </Link>
    )
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        aria-label={`React to this, ${authorName}'s ${originalNoun(media)}`}
        className={className}
        data-testid="add-take"
        data-chooser=""
      >
        <Plus className="size-5" aria-hidden="true" /> React to this
      </button>
      <ReactionChooser open={open} onClose={() => setOpen(false)} postId={postId} authorName={authorName} media={media} ways={reactionWays(f, videos)} />
    </>
  )
}
