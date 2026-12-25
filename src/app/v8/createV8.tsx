import { useEffect, useId, useRef, useState, type CSSProperties } from 'react'
import { Bookmark, Camera, ChevronLeft, Heart, Images, MessageCircle, PenLine, Repeat2, Video } from 'lucide-react'
import { PictureAvatar } from '../avatars'
import { paletteField, useV8Field, type V8Field } from '../v8Colour'
import { ReactGlyph, V8Chip, V8ColourBlock, V8Counts, V8Pill } from '../v8Primitives'
import type { QuickPick } from '../quickPicks'
import { useV8Skin } from './profileCreateSkin'
import './profile-create.css'

/**
 * v8 redesign (design_v3 only), Create (bucket profile-create).
 *
 * V8QuickPicks: the Create sheet's tiles in colour, Library ("Photos, videos"), Photo ("Take one") and Video (the
 * server's own limit, app_video_status max_seconds), with "Text post" as a link while text alone can post. The same
 * picks and the same rules as QuickPickTiles: nothing opens by itself, the camera or the device's picker open only
 * from the member's tap. Browsers can't list a phone's photos, so there is no camera-roll grid: Library opens the
 * standard file picker.
 *
 * V8ComposePreview: the post as it will look in the feed (the v8 colour block, zero counts), from the photo or video
 * already chosen; Edit goes back, Post publishes the same form (every check and limit stays the composer's).
 */

/** "Up to 5 min", "Up to 90s": the server's video limit, in the words the tile shows. */
export function videoLimitLabel(maxSeconds: number | null | undefined): string {
  const s = typeof maxSeconds === 'number' && Number.isFinite(maxSeconds) && maxSeconds > 0 ? Math.round(maxSeconds) : null
  if (s === null) return 'Record one'
  if (s >= 60 && s % 60 === 0) return `Up to ${s / 60} min`
  return `Up to ${s}s`
}

type Tile = { id: Exclude<QuickPick, 'text'>; label: string; sub: string; name: string; Icon: typeof Camera }

/** Light: cobalt, coral, violet (the prototype's order). Dark: the fixed blue, red and violet fields. */
function tileField(i: number, skin: 'light' | 'dark'): V8Field {
  return skin === 'light' ? paletteField([0, 1, 4][i], 'light') : paletteField([5, 1, 3][i], 'dark')
}

export function V8QuickPicks({
  offered,
  onPick,
  busy = false,
  maxSeconds,
  testId = 'quick-picks',
  sub = true,
}: {
  offered: Record<Exclude<QuickPick, 'text'>, boolean> & { text?: boolean }
  onPick: (pick: QuickPick) => void
  busy?: boolean
  maxSeconds?: number | null
  testId?: string
  /** The line under the title (the sheet shows it; the composer's page has its own heading). */
  sub?: boolean
}) {
  const skin = useV8Skin()
  const tiles: Tile[] = (
    [
      { id: 'library', label: 'Library', sub: 'Photos, videos', name: 'Library: choose a photo or video', Icon: Images },
      { id: 'photo', label: 'Photo', sub: 'Take one', name: 'Photo: take a photo', Icon: Camera },
      { id: 'video', label: 'Video', sub: videoLimitLabel(maxSeconds), name: 'Video: record a video', Icon: Video },
    ] as Tile[]
  ).filter((t) => offered[t.id] === true)
  const media = offered.photo || offered.video
  return (
    <div data-testid={`${testId}-v8`}>
      {sub && (
        <p className="v8c-sub" data-testid="v8-create-sub">
          {offered.text ? 'Quick Picks. Start with a photo or a video, or write a text post.' : media ? 'Quick Picks. Start with a photo or a video.' : 'Quick Picks. Start with a photo or a video from your library.'}
        </p>
      )}
      <div role="group" aria-label="What to post" className="v8c-qp" style={{ '--v8c-n': Math.max(1, tiles.length) } as CSSProperties} data-testid={testId}>
        {tiles.map((t, i) => {
          const f = tileField(i, skin)
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => onPick(t.id)}
              disabled={busy}
              aria-label={t.name}
              className="v8c-tile"
              style={{ '--v8-f': f.field, '--v8-t': f.text, '--v8c-pill': f.text === '#FFFFFF' ? 'rgb(0 0 0 / 0.2)' : 'rgb(255 255 255 / 0.45)' } as CSSProperties}
              data-testid={`quick-pick-${t.id}`}
            >
              <span className="v8c-ic" aria-hidden="true">
                <t.Icon strokeWidth={2} />
              </span>
              <span>
                <b>{t.label}</b>
                <small>{t.sub}</small>
              </span>
            </button>
          )
        })}
      </div>
      {offered.text && (
        <div className="v8c-text">
          <button type="button" onClick={() => onPick('text')} disabled={busy} aria-label="Text: write a text post" className="v8c-link" data-testid="quick-pick-text">
            <PenLine className="size-4" aria-hidden="true" /> Text post
          </button>
        </div>
      )}
    </div>
  )
}

/** The chosen photo (an object URL already made by the composer) or video (a file), as the preview's picture. */
function PreviewMedia({ src, file }: { src: string | null; file: File | null }) {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    if (!file || typeof URL.createObjectURL !== 'function') return
    const u = URL.createObjectURL(file)
    setUrl(u)
    return () => URL.revokeObjectURL(u)
  }, [file])
  if (src) return <img src={src} alt="Your photo, as it will show in the feed" className="v8c-prev-media" data-testid="v8-preview-photo" />
  if (url) return <video src={url} muted playsInline preload="metadata" aria-label="Your video, as it will show in the feed" className="v8c-prev-media" data-testid="v8-preview-video" />
  return null
}

export function V8ComposePreview({
  open,
  onEdit,
  profile,
  caption,
  topicLabel,
  photoSrc,
  videoFile,
  postWord,
  cannotPost,
}: {
  open: boolean
  onEdit: () => void
  profile: { id: string; displayName: string }
  caption: string
  topicLabel: string | null
  photoSrc: string | null
  videoFile: File | null
  /** "Post" or "Posting…". */
  postWord: string
  cannotPost: boolean
}) {
  const skin = useV8Skin()
  const titleId = useId()
  const ref = useRef<HTMLDivElement>(null)
  // Dark: the colour sampled from the photo itself; light: the palette's first colour.
  const field = useV8Field({ id: photoSrc ? `preview:${photoSrc}` : null, src: photoSrc, index: 0, skin })
  const close = useRef(onEdit)
  close.current = onEdit
  useEffect(() => {
    if (!open) return
    const before = document.activeElement as HTMLElement | null
    ref.current?.focus({ preventScroll: true })
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        close.current()
      }
    }
    document.addEventListener('keydown', onKey, true)
    return () => {
      document.removeEventListener('keydown', onKey, true)
      before?.focus?.({ preventScroll: true })
    }
  }, [open])
  if (!open) return null
  const head = caption.trim().split('\n')[0] ?? ''
  const zero = (word: string) => `0 ${word}`
  return (
    <div ref={ref} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1} className="v8c-prev" data-testid="v8-compose-preview">
      <div className="v8c-prev-in">
        <div className="v8c-bar">
          <button type="button" onClick={onEdit} aria-label="Back to your post" className="v8c-back" data-testid="v8-preview-back">
            <ChevronLeft className="size-[22px]" strokeWidth={2.2} aria-hidden="true" />
          </button>
          <h2 id={titleId} className="m-0 text-center" style={{ font: '800 17px/22px var(--v8-font-body)' }}>
            Preview
          </h2>
          <span aria-hidden="true" />
        </div>
        <p className="v8c-kick">Preview · how it shows in the feed</p>
        <V8ColourBlock
          field={field}
          layout={skin}
          label="Your post, as it will show in the feed"
          head={<V8Chip avatar={<PictureAvatar id={profile.id} name={profile.displayName} size={30} />} name={profile.displayName} meta={topicLabel ? `Now · ${topicLabel}` : 'Now'} on={skin === 'light' ? 'block' : 'media'} />}
          caption={head || undefined}
          media={<PreviewMedia src={photoSrc} file={videoFile} />}
          counts={
            <V8Counts
              items={[
                { icon: <Heart />, value: '0', label: zero('likes') },
                { icon: <MessageCircle />, value: '0', label: zero('comments') },
                { icon: <Repeat2 />, value: '0', label: zero('reposts') },
                { icon: <Bookmark />, label: 'Save' },
              ]}
            />
          }
          react={
            // Not a control here: the preview shows where React will be.
            <V8Pill tone="white" testId="v8-react">
              <ReactGlyph />
              React
            </V8Pill>
          }
          testId="v8-preview-card"
        />
        <p className="v8c-prev-note" data-testid="v8-preview-note">
          {skin === 'light' || field.source !== 'sampled'
            ? 'The colour comes from the Splitpost palette, rotating through the feed.'
            : 'The colour comes from your photo: Splitpost samples it and tunes it for readable text.'}
        </p>
        <div className="v8c-prev-acts">
          <button type="button" onClick={onEdit} className="v8c-btn" data-tone="secondary" data-testid="v8-preview-edit">
            Edit
          </button>
          <button type="submit" disabled={cannotPost} className="v8c-btn" data-tone="primary" data-testid="v8-preview-post">
            {postWord}
          </button>
        </div>
      </div>
    </div>
  )
}
