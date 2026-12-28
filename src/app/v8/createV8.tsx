import { useEffect, useId, useRef, useState, type CSSProperties } from 'react'
import { AtSign, Bookmark, Camera, Check, ChevronLeft, ChevronRight, Hash, Heart, Images, MessageCircle, PenLine, Repeat2, Sparkles, Video } from 'lucide-react'
import { PictureAvatar } from '../avatars'
import { useV8Field } from '../v8Colour'
import { ReactGlyph, V8Chip, V8ColourBlock, V8Counts, V8Pill } from '../v8Primitives'
import type { QuickPick } from '../quickPicks'
import { POST_SKINS, POST_SKIN_IDS, POST_SKIN_LABELS, skinField, type PostSkinChoice } from '../postSkins'
import { STORY_LIMIT } from '../postExtras'
import { readLabel } from './story'
import { colourStyle } from './person'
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

/** Interest and Mention, as rows (the calmer look): a tinted icon, what it is, what is chosen, a chevron. */
export function V8ComposeRows({ topic, onMention, disabled = false }: { topic: { chosen: boolean; label: string | null; open: boolean; onToggle: () => void } | null; onMention?: () => void; disabled?: boolean }) {
  if (!topic && !onMention) return null
  return (
    <div className="v8c-list" data-quiet="">
      {topic && (
        <button
          type="button"
          onClick={topic.onToggle}
          disabled={disabled}
          aria-expanded={topic.open}
          aria-label={topic.chosen ? `Interest: ${topic.label ?? 'change your interest'}` : 'Interest: add an interest'}
          className="v8c-row"
          data-on={topic.chosen ? '' : undefined}
          data-testid="composer-topic"
        >
          <span className="v8c-row-ic" style={colourStyle(2)} aria-hidden="true">
            <Hash className="size-5" />
          </span>
          <span className="v8c-row-tx">
            <b>Interest</b>
            <span>{topic.chosen ? (topic.label ?? 'Interest added') : 'Help the right people find it'}</span>
          </span>
          <ChevronRight className="v8c-row-chev size-5 shrink-0" aria-hidden="true" />
        </button>
      )}
      {onMention && (
        <button type="button" onClick={onMention} disabled={disabled} aria-label="Mention someone" className="v8c-row" data-testid="composer-mention">
          <span className="v8c-row-ic" style={colourStyle(4)} aria-hidden="true">
            <AtSign className="size-5" />
          </span>
          <span className="v8c-row-tx">
            <b>Mention someone</b>
          </span>
          <ChevronRight className="v8c-row-chev size-5 shrink-0" aria-hidden="true" />
        </button>
      )}
    </div>
  )
}

/** The chosen photo (an object URL already made by the composer) or video (a file), as the preview's picture. */
function PreviewMedia({ src, file, poster = null }: { src: string | null; file: File | null; poster?: string | null }) {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    if (!file || typeof URL.createObjectURL !== 'function') return
    const u = URL.createObjectURL(file)
    setUrl(u)
    return () => URL.revokeObjectURL(u)
  }, [file])
  if (src) return <img src={src} alt="Your photo, as it will show in the feed" className="v8c-prev-media" data-testid="v8-preview-photo" />
  // v8.3: the chosen Thumbnail shows as the video's poster, as it will in the feed.
  if (url) return <video src={url} poster={poster ?? undefined} muted playsInline preload="metadata" aria-label="Your video, as it will show in the feed" className="v8c-prev-media" data-testid="v8-preview-video" />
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
  postSkin = null,
  coverSrc = null,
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
  /** v8.1: the creator's chosen skin (null: Auto). */
  postSkin?: PostSkinChoice
  /** v8.3: a video's chosen Thumbnail: its poster here, and the picture the Auto colour samples (as the Home card). */
  coverSrc?: string | null
}) {
  const skin = useV8Skin()
  const titleId = useId()
  const ref = useRef<HTMLDivElement>(null)
  // Dark: the colour sampled from the photo itself; light: the palette's first colour.
  // v8.1: a picture's Auto colour is sampled from it in both skins (as the Home card); a chosen skin replaces it.
  const sampled = photoSrc ?? (videoFile ? coverSrc : null)
  const auto = useV8Field({ id: sampled ? `preview:${sampled}` : null, src: sampled, index: 0, skin: photoSrc || videoFile ? 'dark' : skin })
  const field = skinField(postSkin, skin, auto)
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
          layout={photoSrc || videoFile ? 'dark' : 'light'}
          label="Your post, as it will show in the feed"
          head={<V8Chip avatar={<PictureAvatar id={profile.id} name={profile.displayName} size={30} />} name={profile.displayName} meta={topicLabel ? `Now · ${topicLabel}` : 'Now'} on={photoSrc || videoFile ? 'media' : 'block'} />}
          caption={head || undefined}
          media={<PreviewMedia src={photoSrc} file={videoFile} poster={coverSrc} />}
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
          {postSkin
            ? `Your ${POST_SKIN_LABELS[postSkin]} skin, tuned for readable text.`
            : field.source !== 'sampled'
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

// ---------------------------------------------------------------------------
// Splitpost v8.1: the post's colour skin and its long-form story (shown only where the server keeps them).

/**
 * The skin picker: Auto (today's colour: sampled from the photo, or the palette) and the eight curated skins, as a
 * radio group of 44px swatches, each drawn in its own colour with "Aa" in its text colour, above a live preview of the
 * caption on the chosen colour (over the photo's fade where there is one). Arrow keys move through the group.
 */
export function V8SkinPicker({
  value,
  onChange,
  caption,
  photoSrc,
  disabled = false,
}: {
  value: PostSkinChoice
  onChange: (v: PostSkinChoice) => void
  caption: string
  photoSrc?: string | null
  disabled?: boolean
}) {
  const skin = useV8Skin()
  const labelId = useId()
  const auto = useV8Field({ id: photoSrc ? `preview:${photoSrc}` : null, src: photoSrc ?? null, index: 0, skin: photoSrc ? 'dark' : skin })
  const field = skinField(value, skin, auto)
  const options: PostSkinChoice[] = [null, ...POST_SKIN_IDS]
  const refs = useRef<Array<HTMLButtonElement | null>>([])
  const at = options.indexOf(value)
  const move = (i: number) => {
    const n = (i + options.length) % options.length
    onChange(options[n])
    refs.current[n]?.focus()
  }
  const head = caption.trim().split('\n')[0] ?? ''
  return (
    <div className="v8c-skins" data-testid="v8-skin-picker">
      <p className="v8c-label" id={labelId}>
        Colour
      </p>
      <div
        className="v8c-skin-prev"
        style={{ '--v8-f': field.field, '--v8-t': field.text, '--v8-pill': field.pill } as CSSProperties}
        data-photo={photoSrc ? '' : undefined}
        data-testid="v8-skin-preview"
        aria-hidden="true"
      >
        {photoSrc && <img src={photoSrc} alt="" className="v8c-skin-prev-img" />}
        <span className="v8c-skin-prev-cap">{head || 'Your caption here'}</span>
      </div>
      <div role="radiogroup" aria-labelledby={labelId} className="v8c-skin-row">
        {options.map((o, i) => {
          const f = o ? POST_SKINS[o][skin] : null
          const name = o ? POST_SKIN_LABELS[o] : 'Auto'
          const on = o === value
          return (
            <button
              key={o ?? 'auto'}
              ref={(el) => {
                refs.current[i] = el
              }}
              type="button"
              role="radio"
              aria-checked={on}
              aria-label={o ? `${name} skin` : 'Auto: colour from your photo or the Splitpost palette'}
              title={name}
              tabIndex={on || (at < 0 && i === 0) ? 0 : -1}
              disabled={disabled}
              onClick={() => onChange(o)}
              onKeyDown={(e) => {
                if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
                  e.preventDefault()
                  move(i + 1)
                } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
                  e.preventDefault()
                  move(i - 1)
                }
              }}
              className="v8c-skin"
              data-auto={o ? undefined : ''}
              style={f ? ({ '--v8-f': f.field, '--v8-t': f.text } as CSSProperties) : undefined}
              data-testid={`v8-skin-${o ?? 'auto'}`}
            >
              <span aria-hidden="true">{o ? 'Aa' : <Sparkles className="size-4" />}</span>
              {on && (
                <span className="v8c-skin-on" aria-hidden="true">
                  <Check className="size-3" strokeWidth={3} />
                </span>
              )}
            </button>
          )
        })}
      </div>
      <p className="v8c-skin-name" aria-live="polite" data-testid="v8-skin-name">
        {value ? POST_SKIN_LABELS[value] : 'Auto · from your photo or the palette'}
      </p>
    </div>
  )
}

/**
 * "Add a story": an optional long-form body read on the post's own page, under the caption (whose limit stays as it
 * is). Plain text: a blank line starts a paragraph, "## " a heading, "> " a pull quote, "---" a section break.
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
