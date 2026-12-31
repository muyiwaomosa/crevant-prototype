import { useEffect, useId, useRef, useState, type CSSProperties } from 'react'
import { Camera, Images, PenLine, Video } from 'lucide-react'
import type { QuickPick } from '../quickPicks'
import { STORY_LIMIT } from '../postExtras'
import { MAX_SECONDS } from '../videoPrep'
import { readLabel } from './story'
import { colourStyle } from './person'
import './profile-create.css'

/**
 * v8 redesign (design_v3 only), Create (bucket profile-create).
 *
 * V8QuickPicks: the Create sheet's tiles in colour, Library ("Photos, videos"), Photo ("Take one") and Video (the
 * server's own limit, app_video_status max_seconds, but never more than the camera records), with "Text post" as a link while text alone can post. The same
 * picks and the same rules as QuickPickTiles: nothing opens by itself, the camera or the device's picker open only
 * from the member's tap. Browsers can't list a phone's photos, so there is no camera-roll grid: Library opens the
 * standard file picker.
 */

/** "Up to 5 min", "Up to 90s": the server's video limit, in the words the tile shows. */
export function videoLimitLabel(maxSeconds: number | null | undefined): string {
  const s = typeof maxSeconds === 'number' && Number.isFinite(maxSeconds) && maxSeconds > 0 ? Math.round(maxSeconds) : null
  if (s === null) return 'Record one'
  if (s >= 60 && s % 60 === 0) return `Up to ${s / 60} min`
  return `Up to ${s}s`
}

type Tile = { id: Exclude<QuickPick, 'text'>; label: string; sub: string; name: string; Icon: typeof Camera }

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
  const tiles: Tile[] = (
    [
      { id: 'library', label: 'Library', sub: 'Photos, videos', name: 'Library: choose a photo or video', Icon: Images },
      { id: 'photo', label: 'Photo', sub: 'Take one', name: 'Photo: take a photo', Icon: Camera },
      { id: 'video', label: 'Video', sub: videoLimitLabel(typeof maxSeconds === 'number' ? Math.min(maxSeconds, MAX_SECONDS) : maxSeconds), name: 'Video: record a video', Icon: Video },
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
        {tiles.map((t) => {
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => onPick(t.id)}
              disabled={busy}
              aria-label={t.name}
              className="v8c-tile"
              style={colourStyle({ library: 0, photo: 1, video: 4 }[t.id])}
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

/**
 * A post's long-form story, read on its own page under the caption. Create no longer offers it (founder decision,
 * Dec 29, 2026: a caption is enough); this edits the story of a post that already has one. Plain text: a blank line starts a paragraph, "## " a heading, "> " a pull quote, "---" a section break.
 */
export function V8StoryField({ value, onChange, disabled = false }: { value: string; onChange: (v: string) => void; disabled?: boolean }) {
  const id = useId()
  const helpId = useId()
  const [open, setOpen] = useState(value.trim() !== '')
  const ref = useRef<HTMLTextAreaElement>(null)
  // A story filled in after the field appears (the post editor loads the saved one) opens it.
  const hasText = value.trim() !== ''
  useEffect(() => {
    if (hasText) setOpen(true)
  }, [hasText])
  useEffect(() => {
    const el = ref.current
    if (!el) return
    el.style.height = 'auto'
    if (el.scrollHeight > 0) el.style.height = `${Math.min(el.scrollHeight, 560)}px`
  }, [value, open])
  const length = [...value.trim()].length
  const over = length > STORY_LIMIT
  if (!open)
    return (
      <div className="v8c-list">
        <button type="button" className="v8c-row" onClick={() => setOpen(true)} disabled={disabled} data-testid="v8-story-open">
          <span className="v8c-row-ic" aria-hidden="true">
            <PenLine className="size-5" />
          </span>
          <span className="v8c-row-tx">
            <b>Add a story</b>
            <span>Write more, read on your post’s own page</span>
          </span>
        </button>
      </div>
    )
  return (
    <div className="v8c-story" data-testid="v8-story-field">
      <label className="v8c-label" htmlFor={id}>
        Story
      </label>
      <textarea
        id={id}
        ref={ref}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        readOnly={disabled}
        rows={6}
        aria-describedby={helpId}
        placeholder="Tell the story behind your post…"
        className="v8c-story-text"
        data-testid="v8-story-text"
      />
      <p className="v8c-story-help" id={helpId}>
        Optional. A blank line starts a new paragraph; start a line with ## for a heading, &gt; for a quote, or --- for a break.
      </p>
      <p className="v8c-story-count" aria-live="polite" data-over={over ? '' : undefined} data-testid="v8-story-count">
        {length > 0 ? `${readLabel(value)} · ` : ''}
        {length.toLocaleString('en-US')}/{STORY_LIMIT.toLocaleString('en-US')}
      </p>
    </div>
  )
}
