import clsx from 'clsx'
import { useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import { Camera, Images, PenLine, Video } from 'lucide-react'
import { Sheet } from '../components/ui'
import { handCreateFile, startCreateCamera } from './createCamera'
import { PHOTO_ACCEPT } from './media'
import { VIDEO_ACCEPT, useVideoStatus } from './video'
import { useDesignV3On } from './designV2'
import { V8QuickPicks } from './v8/createV8'

/**
 * SP-PRODUCT-007 Porcelain refinements (founder amendment, Dec 23), Create Post Option B, Quick Picks: three equal
 * tiles, Library (soft seafoam), Photo (soft apricot) and Video (soft lavender). Nothing opens by itself: the camera
 * and its permission prompt, or the device's picker, open only from the member's tap on a tile. Text (soft cobalt) is
 * offered only while text alone can post: visual_first off (founder decision B1, Dec 23). With it on there is no Text.
 */
export type QuickPick = 'library' | 'photo' | 'video' | 'text'

const TILES: { id: QuickPick; label: string; name: string; Icon: typeof Camera; tone: string }[] = [
  { id: 'library', label: 'Library', name: 'Library: choose a photo or video', Icon: Images, tone: 'bg-pick-library' },
  { id: 'photo', label: 'Photo', name: 'Photo: take a photo', Icon: Camera, tone: 'bg-pick-photo' },
  { id: 'video', label: 'Video', name: 'Video: record a video', Icon: Video, tone: 'bg-pick-video' },
  { id: 'text', label: 'Text', name: 'Text: write a text post', Icon: PenLine, tone: 'bg-pick-text' },
]

/** The tiles, in the order shown; a kind that can't be used here (photos or videos off, no camera switch) is left out. */
export function QuickPickTiles({
  offered,
  onPick,
  busy = false,
  testId = 'quick-picks',
}: {
  offered: Record<Exclude<QuickPick, 'text'>, boolean> & { text?: boolean }
  onPick: (pick: QuickPick) => void
  busy?: boolean
  testId?: string
}) {
  const tiles = TILES.filter((t) => offered[t.id] === true)
  return (
    <div
      role="group"
      aria-label="What to post"
      className={clsx('grid gap-2.5', tiles.length === 3 ? 'grid-cols-3' : tiles.length === 2 || tiles.length === 4 ? 'grid-cols-2' : 'grid-cols-1')}
      data-testid={testId}
    >
      {tiles.map((t) => (
        <button
          key={t.id}
          type="button"
          onClick={() => onPick(t.id)}
          disabled={busy}
          aria-label={t.name}
          className={clsx(
            'flex aspect-[1.05] min-h-24 flex-col items-center justify-center gap-2 rounded-[20px] text-body font-semibold text-on-pick outline-offset-2 transition-transform motion-safe:active:scale-[0.98] disabled:opacity-50',
            t.tone,
          )}
          data-testid={`quick-pick-${t.id}`}
        >
          <t.Icon className="size-8" strokeWidth={1.6} aria-hidden="true" />
          <span>{t.label}</span>
        </button>
      ))}
    </div>
  )
}

/**
 * The Create sheet opened by the Create tab: Photo and Video ask for the camera inside the tap (as Create, Capture,
 * Publish did) and open Create on the full-screen camera in that mode; Library opens the device's picker inside the
 * tap and hands the one chosen photo or video to Create, which opens on its preview. Closing changes nothing.
 */
export function CreateSheet({
  open,
  onClose,
  photos,
  videos,
  camera,
  text = false,
}: {
  open: boolean
  onClose: () => void
  /** Photo posts and video posts open on this app. */
  photos: boolean
  videos: boolean
  /** The live camera switch is on. */
  camera: boolean
  /** Text alone can be posted (visual_first off): Text opens Create on its text box. */
  text?: boolean
}) {
  const navigate = useNavigate()
  const input = useRef<HTMLInputElement>(null)
  // v8 redesign (design_v3): the tiles in colour with their short lines, and Text as a link (createV8.tsx).
  const v8 = useDesignV3On()
  const maxSeconds = useVideoStatus()?.maxSeconds ?? null
  const accept = [photos ? PHOTO_ACCEPT : '', videos ? VIDEO_ACCEPT : ''].filter(Boolean).join(',')
  const go = () => {
    onClose()
    navigate('/app/new')
  }
  const onPick = (pick: QuickPick) => {
    if (pick === 'text') {
      go()
      return
    }
    if (pick === 'library') {
      // The member's own tap: the picker opens now, never by itself.
      input.current?.click()
      return
    }
    startCreateCamera(pick)
    go()
  }
  return (
    <Sheet open={open} onClose={onClose} title="Create a post" testId="create-sheet">
      {v8 ? (
        <V8QuickPicks offered={{ library: photos || videos, photo: camera && photos, video: camera && videos, text }} onPick={onPick} maxSeconds={maxSeconds} />
      ) : (
        <QuickPickTiles offered={{ library: photos || videos, photo: camera && photos, video: camera && videos, text }} onPick={onPick} />
      )}
      <input
        ref={input}
        type="file"
        accept={accept}
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        data-testid="create-sheet-input"
        onChange={(e) => {
          const file = e.currentTarget.files?.[0]
          e.currentTarget.value = ''
          if (!file) return
          handCreateFile(file)
          go()
        }}
      />
      <div className="h-2" />
    </Sheet>
  )
}
