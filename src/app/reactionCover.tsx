import { useEffect, useRef, useState } from 'react'
import { ChevronRight, Image as ImageIcon } from 'lucide-react'
import { useAppApi } from './AppApiContext'
import { CoverPicker } from './coverPicker'
import { useDesignV3On } from './designV2'

/**
 * v8.3 (founder, Dec 26: "for reaction thumbnail, there should be a default one anyway, and the option for a
 * thumbnail"): Thumbnail for a video reaction, before it is shared. The same sheet as a video post's (CoverPicker: a
 * frame from the reaction's own video with a scrubber, or a photo cropped to the video's shape, with the ideal sizes).
 *
 * Self-contained, so the reaction screens (reactionFlow.tsx, owned elsewhere) need three small hooks only:
 *   const cover = useReactionCover()                          // the chosen cover, if any
 *   <ReactionCoverRow clip={file} cover={cover} disabled={busy} />   // the row and its sheet (design_v3 only)
 *   await cover.send(uploadId)                                 // after the clip is uploaded, before the reaction is created
 *
 * Stored exactly as a post's cover: the reaction video's poster slot (post-media video-poster), while the upload is
 * still open (pending or stored), so no database change. The Edge Function decodes and re-encodes it with the same
 * photo checks as every poster and photo, and a refused picture stops the share with its reason (Try again resends it).
 * Without a chosen cover the automatic poster (prepareAndUpload: a frame of the clip) stays, as today.
 */
export type ReactionCover = {
  /** The chosen cover (JPEG) and a link to show it; null for the automatic frame. */
  jpeg: Blob | null
  url: string | null
  choose: (jpeg: Blob) => void
  clear: () => void
  /** Sends the chosen cover to the uploaded clip's poster slot; nothing without one. */
  send: (uploadId: string) => Promise<void>
}

export function useReactionCover(): ReactionCover {
  const api = useAppApi()
  const [chosen, setChosen] = useState<{ jpeg: Blob; url: string | null } | null>(null)
  const last = useRef<string | null>(null)
  useEffect(() => () => void (last.current && URL.revokeObjectURL?.(last.current)), [])
  const replace = (next: { jpeg: Blob; url: string | null } | null) => {
    if (last.current) URL.revokeObjectURL?.(last.current)
    last.current = next?.url ?? null
    setChosen(next)
  }
  return {
    jpeg: chosen?.jpeg ?? null,
    url: chosen?.url ?? null,
    choose: (jpeg) => replace({ jpeg, url: typeof URL.createObjectURL === 'function' ? URL.createObjectURL(jpeg) : null }),
    clear: () => replace(null),
    send: async (uploadId) => {
      if (chosen) await api.uploadVideoPoster(uploadId, chosen.jpeg)
    },
  }
}

/** The Thumbnail row and its sheet, for the reaction's preview. design_v3 only (the sheet is v8); classic: nothing. */
export function ReactionCoverRow({ clip, cover, disabled = false, width, height }: { clip: Blob; cover: ReactionCover; disabled?: boolean; width?: number | null; height?: number | null }) {
  const v3 = useDesignV3On()
  const [open, setOpen] = useState(false)
  if (!v3) return null
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        disabled={disabled}
        className="flex min-h-12 w-full items-center gap-3 rounded-card bg-surface-inset px-3 py-2 text-left text-text-primary disabled:opacity-60"
        aria-haspopup="dialog"
        data-testid="reaction-cover-open"
      >
        <span className="grid size-10 shrink-0 place-items-center overflow-hidden rounded-md bg-surface-page" aria-hidden="true">
          {cover.url ? <img src={cover.url} alt="" className="size-full object-cover" data-testid="reaction-cover-chosen" /> : <ImageIcon className="size-5" />}
        </span>
        <span className="grid min-w-0 flex-1">
          <b className="text-meta font-bold">Thumbnail</b>
          <span className="text-caption text-text-secondary">{cover.jpeg ? 'Your chosen cover' : 'Automatic. Choose a frame or a photo'}</span>
        </span>
        <ChevronRight className="size-5 shrink-0" aria-hidden="true" />
      </button>
      <CoverPicker
        open={open}
        onClose={() => setOpen(false)}
        video={clip}
        width={width}
        height={height}
        custom={cover.jpeg !== null}
        onChoose={cover.choose}
        onAutomatic={cover.clear}
      />
    </>
  )
}
