import { useState } from 'react'
import clsx from 'clsx'
import { Camera, Video } from 'lucide-react'
import { buttonClass } from '../components/ui'
import type { ReactionOriginal } from './api'
import { LiveCamera, requestCamera, type CameraKind } from './liveCamera'

export { recordingType } from './liveCamera'

/**
 * SP-PRODUCT-004 3.2 (take_capture): record a take's photo or video with the device camera and microphone, with the
 * original playing in a small window while recording. The camera itself is the shared LiveCamera (also behind Create
 * Post's Camera button): front camera first for a take, switchable, photo or video, timer, then retake or use.
 * The result is an ordinary file handed to the composer, which prepares and checks it exactly as a chosen file (the
 * same types, size, length and upload). Nothing of the original is copied into the recording, and the original's
 * video never counts towards a qualified completion here.
 */
export function TakeCapture({
  original,
  photos,
  videos,
  onFile,
  disabled = false,
  showOriginal = true,
  videoLabel = 'Record video',
}: {
  original: ReactionOriginal
  photos: boolean
  videos: boolean
  /** The recording, and for a video how long it ran (measured here; the server measures the stored file again). */
  onFile: (file: File, meta?: { durationMs: number }) => void
  disabled?: boolean
  /** SP-PRODUCT-004 3.3: false for a piece recorded before the original, so the original never has to play first. */
  showOriginal?: boolean
  videoLabel?: string
}) {
  const [open, setOpen] = useState<CameraKind | null>(null)
  const [request, setRequest] = useState<Promise<MediaStream> | undefined>(undefined)
  // The permission request goes out in the tap itself, so the browser shows its own prompt straight away.
  const capture = (k: CameraKind) => {
    setRequest(requestCamera(k, 'user'))
    setOpen(k)
  }
  if (!photos && !videos) return null
  if (open)
    return (
      <div data-testid="take-capture" data-capturing={open}>
        <LiveCamera
          photos={photos}
          videos={videos}
          facing="user"
          startKind={open}
          original={original}
          showOriginal={showOriginal}
          onFile={onFile}
          onClose={() => {
            setOpen(null)
            setRequest(undefined)
          }}
          name="take"
          request={request}
        />
      </div>
    )
  return (
    <div className="grid gap-2" data-testid="take-capture">
      <div className="flex flex-wrap gap-2">
        {photos && (
          <button type="button" disabled={disabled} onClick={() => capture('photo')} className={clsx(buttonClass('secondary', 'sm'), 'h-11')} data-testid="capture-open-photo">
            <Camera className="size-4" aria-hidden="true" /> Record photo
          </button>
        )}
        {videos && (
          <button type="button" disabled={disabled} onClick={() => capture('video')} className={clsx(buttonClass('secondary', 'sm'), 'h-11')} data-testid="capture-open-video">
            <Video className="size-4" aria-hidden="true" /> {videoLabel}
          </button>
        )}
      </div>
    </div>
  )
}
