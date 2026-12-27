import clsx from 'clsx'
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, Eye, FileVideo, Minus, Plus, RefreshCw, Trash2, Type, X } from 'lucide-react'
import { buttonClass } from '../components/ui'
import { messageFor, newRequestId, type ReactionOriginal, type SequencePieceInput } from './api'
import { useAppApi } from './AppApiContext'
import { useMentionField } from './mentionSuggest'
import { useFeaturesState } from './onboarding'
import { TakeCapture } from './takeCapture'
import { SequencePlayer, type PlayerOriginal } from './takePlayer'
import { MAX_PIECES, MAX_TEXT, MODES, inPlaybackOrder, sequenceProblems, type Placement, type ReactionMode, type SequenceProblem } from './takeSequence'
import { formatDuration, prepareAndUpload } from './videoPrep'
import { useVideoLinks } from './video'

/**
 * SP-PRODUCT-004 3.3 (take_sequencing): building a sequenced take on the take screen. The member picks a way to react,
 * adds pieces (recorded with the camera, chosen from their files, or written: a written line only alongside at least one
 * clip, since a reaction is a video, founder decision Dec 27), sets the moments in the original for
 * pauses and picture in picture, retakes, edits, moves or deletes any piece, previews the whole take as viewers will
 * see it, and publishes. Recording an intro never needs the original to be played first.
 *
 * Publishing: each clip goes through the existing video pipeline (checks, conversion, upload, the server's file check,
 * limits and quotas), then the take and its pieces are stored in one call, once per request id, so a retry after a
 * lost answer publishes nothing twice and reuses clips already uploaded.
 */

type Clip = { file: File; url: string; durationMs: number }
type Draft = { key: string; placement: Placement; atMs?: number; text?: string; clip?: Clip }

const PLACEMENT_NAME: Record<Placement, string> = { before: 'intro', after: 'closing', alongside: 'picture in picture', pause: 'pause comment' }
const PROBLEM_TEXT: Record<SequenceProblem, string> = {
  empty: 'Add at least one piece.',
  too_many: `A reaction has up to ${MAX_PIECES} pieces.`,
  needs_one_kind: 'Each piece is a clip or a line of text.',
  text_too_long: `Keep each line to ${MAX_TEXT} characters.`,
  point_needed: 'Choose a moment in the original.',
  point_not_allowed: 'Only pauses and picture in picture have a moment.',
  point_outside: 'That moment is past the end of the original.',
  pauses_too_close: 'Leave at least a second between pauses.',
  clips_too_long: 'Your clips together can run up to 5 minutes.',
  text_not_allowed: 'Text pieces are not available.',
  needs_clip: 'Add at least one video clip. A reaction is a video; lines of text go with your clips.',
}

let seq = 0
const nextKey = () => `piece-${++seq}`

/** How long a chosen file runs, read from its metadata (0 when the browser can't tell; the server checks it again). */
function clipLength(url: string): Promise<number> {
  return new Promise((resolve) => {
    if (typeof document === 'undefined') return resolve(0)
    const v = document.createElement('video')
    const done = (ms: number) => {
      clearTimeout(t)
      resolve(ms)
    }
    const t = setTimeout(() => done(0), 3000)
    v.preload = 'metadata'
    v.onloadedmetadata = () => done(Number.isFinite(v.duration) ? Math.round(v.duration * 1000) : 0)
    v.onerror = () => done(0)
    v.src = url
  })
}

function revoke(url: string) {
  if (typeof URL.revokeObjectURL === 'function') URL.revokeObjectURL(url)
}
function objectUrl(file: File) {
  return typeof URL.createObjectURL === 'function' ? URL.createObjectURL(file) : `blob:${file.name}`
}

export function TakeSequenceEditor({
  original,
  videos,
  camera = true,
  onLive,
}: {
  original: ReactionOriginal
  /** Whether the member can record or upload clips now (video posts on). Create shows this editor only while they are. */
  videos: boolean
  /** live_camera: false hides recording (and Record again); choosing clips from files stays. */
  camera?: boolean
  onLive: (takeId: string) => void
}) {
  const api = useAppApi()
  const isVideo = original.media?.kind === 'video'
  const originalMs = original.media?.kind === 'video' ? original.media.durationMs : 0
  const links = useVideoLinks(isVideo ? original.id : null)
  const [mode, setMode] = useState<ReactionMode>('before')
  const [pieces, setPieces] = useState<Draft[]>([])
  const [moment, setMoment] = useState(0)
  const [writing, setWriting] = useState<{ placement: Placement; key?: string; text: string } | null>(null)
  const [retaking, setRetaking] = useState<string | null>(null)
  const [caption, setCaption] = useState('')
  const [preview, setPreview] = useState(false)
  const [phase, setPhase] = useState<{ kind: 'idle' } | { kind: 'uploading'; n: number; of: number; percent: number } | { kind: 'posting' } | { kind: 'failed'; message: string }>({ kind: 'idle' })
  const uploaded = useRef(new Map<string, string>())
  const requestId = useRef(newRequestId())
  const fileInput = useRef<HTMLInputElement>(null)
  const filePlacement = useRef<{ placement: Placement; key?: string } | null>(null)
  const scrubber = useRef<HTMLVideoElement>(null)
  const captionId = useId()
  const urls = useRef(new Set<string>())
  useEffect(() => () => urls.current.forEach(revoke), [])

  const ordered = useMemo(() => inPlaybackOrder(pieces), [pieces])
  const problems = sequenceProblems(
    ordered.map((p) => ({ placement: p.placement, ...(p.atMs !== undefined ? { atMs: p.atMs } : {}), ...(p.clip ? { clip: { uploadId: p.key, durationMs: p.clip.durationMs } } : { text: p.text }) })),
    isVideo ? originalMs : 0,
    { clipRequired: true },
  )
  const busy = phase.kind === 'uploading' || phase.kind === 'posting'
  // SP-PRODUCT-005 B3: the caption is the reaction's text, so @ offers people as in the composer.
  const features = useFeaturesState()
  const captionMention = useMentionField(caption, setCaption, features?.mentions === true && !busy)
  // SP-PRODUCT-005 B3.5 (sequenced_mentions): the same @ suggestions in a line of text; the server records them with
  // the reaction (one alert per member however many lines name them).
  const lineMention = useMentionField(
    writing?.text ?? '',
    (text) => setWriting((w) => (w ? { ...w, text } : w)),
    features?.mentions === true && features?.sequencedMentions === true && writing !== null && !busy,
  )
  const modeInfo = MODES.find((m) => m.id === mode)!
  const full = pieces.length >= MAX_PIECES
  const pointed = (p: Placement) => p === 'alongside' || p === 'pause'

  function change(fn: (list: Draft[]) => Draft[]) {
    setPieces(fn)
    if (phase.kind === 'failed') setPhase({ kind: 'idle' })
  }
  function addClip(placement: Placement, file: File, durationMs: number, replaceKey?: string) {
    const url = objectUrl(file)
    urls.current.add(url)
    const clip = { file, url, durationMs }
    if (replaceKey) {
      // A retake: the new recording takes the old one's place; the old one is forgotten, uploaded or not.
      uploaded.current.delete(replaceKey)
      change((list) => list.map((p) => (p.key === replaceKey ? (p.clip && revoke(p.clip.url), { ...p, clip, text: undefined }) : p)))
      setRetaking(null)
      return
    }
    change((list) => [...list, { key: nextKey(), placement, ...(pointed(placement) ? { atMs: moment } : {}), clip }])
  }
  async function picked(file: File | undefined) {
    const target = filePlacement.current
    filePlacement.current = null
    if (!file || !target) return
    const url = objectUrl(file)
    const ms = await clipLength(url)
    revoke(url)
    addClip(target.placement, file, ms, target.key)
  }
  function saveText() {
    if (!writing) return
    const text = writing.text.trim()
    if (text === '') return
    if (writing.key) change((list) => list.map((p) => (p.key === writing.key ? { ...p, text, clip: undefined } : p)))
    else change((list) => [...list, { key: nextKey(), placement: writing.placement, ...(pointed(writing.placement) ? { atMs: moment } : {}), text }])
    if (writing.key) uploaded.current.delete(writing.key)
    setWriting(null)
  }
  function remove(key: string) {
    uploaded.current.delete(key)
    change((list) => list.filter((p) => (p.key === key ? (p.clip && revoke(p.clip.url), false) : true)))
  }
  function move(key: string, by: -1 | 1) {
    change((list) => {
      const i = list.findIndex((p) => p.key === key)
      const same = list.map((p, j) => ({ p, j })).filter((x) => x.p.placement === list[i].placement)
      const at = same.findIndex((x) => x.j === i)
      const other = same[at + by]
      if (!other) return list
      const out = [...list]
      ;[out[i], out[other.j]] = [out[other.j], out[i]]
      return out
    })
  }
  function setPoint(key: string, ms: number) {
    change((list) => list.map((p) => (p.key === key ? { ...p, atMs: Math.min(Math.max(0, Math.round(ms)), originalMs) } : p)))
  }

  async function publish() {
    if (busy || problems.length > 0 || caption.trim() === '') return
    try {
      const clips = ordered.filter((p) => p.clip)
      for (let i = 0; i < clips.length; i++) {
        const p = clips[i]
        if (uploaded.current.has(p.key)) continue
        setPhase({ kind: 'uploading', n: i + 1, of: clips.length, percent: 0 })
        const r = await prepareAndUpload(api, p.clip!.file, 'post', {
          stage: () => undefined,
          progress: (f) => setPhase({ kind: 'uploading', n: i + 1, of: clips.length, percent: Math.round(f * 100) }),
        })
        uploaded.current.set(p.key, r.uploadId)
      }
      setPhase({ kind: 'posting' })
      const inputs: SequencePieceInput[] = ordered.map((p) => ({
        placement: p.placement,
        ...(p.atMs !== undefined ? { at_ms: p.atMs } : {}),
        ...(p.clip ? { upload_id: uploaded.current.get(p.key)! } : { text: p.text }),
      }))
      const id = await api.createSequencedReaction!(original.id, caption.trim(), requestId.current, inputs)
      setPhase({ kind: 'idle' })
      onLive(id)
    } catch (e) {
      setPhase({ kind: 'failed', message: messageFor(e) })
    }
  }

  const playerOriginal: PlayerOriginal =
    isVideo ? { kind: 'video', src: links?.src ?? null, poster: links?.poster ?? null, durationMs: originalMs } : { kind: 'still', node: <p className="whitespace-pre-wrap text-body text-sp-ink">{original.body}</p> }
  const chip = (on: boolean) => clsx('inline-flex min-h-11 items-center rounded-full px-3.5 text-meta font-semibold disabled:opacity-50', on ? 'bg-brand-600 text-white' : 'border border-hairline text-ink-700')

  return (
    <div className="grid gap-4" data-testid="sequence-editor">
      <div role="radiogroup" aria-label="How you react">
        <p className="text-meta font-semibold text-ink-700">How you react</p>
        <div className="mt-2 flex flex-wrap gap-2">
          {MODES.map((m) => (
            <button
              key={m.id}
              type="button"
              role="radio"
              aria-checked={mode === m.id}
              disabled={busy || (m.needsVideo && !isVideo)}
              onClick={() => setMode(m.id)}
              className={chip(mode === m.id)}
              data-testid={`seq-mode-${m.id}`}
            >
              {m.label}
            </button>
          ))}
        </div>
        <p className="mt-1.5 text-meta text-sp-muted">{modeInfo.hint}</p>
        {!isVideo && <p className="text-caption text-sp-muted">Pauses and picture in picture need a video original.</p>}
      </div>

      {modeInfo.needsVideo && isVideo && (
        <div className="grid gap-1.5" data-testid="seq-moment">
          <p className="text-meta font-semibold text-ink-700">Choose the moment in the original</p>
          <video
            ref={scrubber}
            src={links?.src ?? undefined}
            poster={links?.poster ?? undefined}
            controls
            playsInline
            preload="metadata"
            className="max-h-72 w-full rounded-media bg-surface-media"
            onTimeUpdate={(e) => setMoment(Math.round(e.currentTarget.currentTime * 1000))}
            onSeeked={(e) => setMoment(Math.round(e.currentTarget.currentTime * 1000))}
            data-testid="seq-original-video"
          />
          <p className="text-meta text-sp-ink">
            Moment: <span className="font-semibold tabular-nums" data-testid="seq-moment-value">{formatDuration(moment)}</span>
          </p>
        </div>
      )}

      <div className="grid gap-3">
        {modeInfo.placements.map((placement) => (
          <div key={placement} className="grid gap-2 rounded-2xl border border-hairline p-3" data-testid={`seq-add-${placement}`}>
            <p className="text-meta font-semibold text-ink-700">
              Add {placement === 'before' ? 'an intro' : placement === 'after' ? 'a closing' : placement === 'pause' ? `a comment at ${formatDuration(moment)}` : `yourself from ${formatDuration(moment)}`}
            </p>
            <div className="flex flex-wrap gap-2">
              {videos && camera && (
                <TakeCapture
                  original={original}
                  photos={false}
                  videos
                  disabled={busy || full}
                  showOriginal={placement === 'alongside'}
                  videoLabel={`Record ${PLACEMENT_NAME[placement]}`}
                  onFile={(file, meta) => addClip(placement, file, meta?.durationMs ?? 0)}
                />
              )}
              {videos && (
                <button
                  type="button"
                  disabled={busy || full}
                  onClick={() => {
                    filePlacement.current = { placement }
                    fileInput.current?.click()
                  }}
                  className={clsx(buttonClass('secondary', 'sm'), 'h-11')}
                  data-testid={`seq-file-${placement}`}
                >
                  <FileVideo className="size-4" aria-hidden="true" /> Choose a clip
                </button>
              )}
              <button
                type="button"
                disabled={busy || full}
                onClick={() => setWriting({ placement, text: '' })}
                className={clsx(buttonClass('secondary', 'sm'), 'h-11')}
                data-testid={`seq-write-${placement}`}
              >
                <Type className="size-4" aria-hidden="true" /> Write {PLACEMENT_NAME[placement]}
              </button>
            </div>
          </div>
        ))}
        <input ref={fileInput} type="file" accept="video/*" className="sr-only" tabIndex={-1} aria-hidden="true" onChange={(e) => { void picked(e.target.files?.[0]); e.target.value = '' }} data-testid="seq-file-input" />
      </div>

      {writing && (
        <div className="grid gap-2 rounded-2xl border border-brand-200 p-3" data-testid="seq-writing">
          <label className="text-meta font-semibold text-ink-700">
            {writing.key ? 'Edit your words' : `Your ${PLACEMENT_NAME[writing.placement]}`}
            <textarea
              ref={lineMention.ref}
              value={writing.text}
              maxLength={MAX_TEXT}
              rows={3}
              onChange={(e) => {
                setWriting({ ...writing, text: e.target.value })
                lineMention.track(e.target)
              }}
              onSelect={(e) => lineMention.track(e.currentTarget)}
              className="mt-1 block w-full rounded-xl border border-hairline bg-card p-2 text-body font-normal text-ink-900"
              data-testid="seq-writing-text"
            />
          </label>
          {lineMention.suggestions}
          <div className="flex gap-2">
            <button type="button" onClick={saveText} disabled={writing.text.trim() === ''} className={clsx(buttonClass('primary', 'sm'), 'h-11')} data-testid="seq-writing-save">
              {writing.key ? 'Save' : 'Add'}
            </button>
            <button type="button" onClick={() => setWriting(null)} className={clsx(buttonClass('secondary', 'sm'), 'h-11')}>
              Cancel
            </button>
          </div>
        </div>
      )}

      <div>
        <p className="text-meta font-semibold text-ink-700">
          Your sequence <span className="font-normal text-sp-muted">({pieces.length} of {MAX_PIECES})</span>
        </p>
        {ordered.length === 0 ? (
          <p className="mt-1 text-meta text-sp-muted">Nothing yet. Add a piece above.</p>
        ) : (
          <ol className="mt-2 grid gap-2" data-testid="seq-pieces">
            {ordered.map((p) => {
              const group = ordered.filter((x) => x.placement === p.placement)
              const first = group[0] === p
              const last = group[group.length - 1] === p
              return (
                <li key={p.key} className="grid gap-2 rounded-2xl border border-hairline p-3" data-testid="seq-piece" data-placement={p.placement} data-kind={p.clip ? 'clip' : 'text'}>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-meta font-semibold text-ink-900">
                      {p.placement === 'before' ? 'Intro' : p.placement === 'after' ? 'Closing' : p.placement === 'pause' ? `Pause at ${formatDuration(p.atMs ?? 0)}` : `Picture in picture from ${formatDuration(p.atMs ?? 0)}`}
                    </span>
                    <span className="text-caption text-sp-muted">{p.clip ? (p.clip.durationMs > 0 ? `Clip, ${formatDuration(p.clip.durationMs)}` : 'Clip') : 'Text'}</span>
                  </div>
                  {p.clip ? (
                    <video src={p.clip.url} controls playsInline preload="metadata" className="max-h-48 w-full rounded-xl bg-surface-media" data-testid="seq-piece-clip" />
                  ) : (
                    <p className="whitespace-pre-wrap break-words text-body text-sp-ink" data-testid="seq-piece-text">{p.text}</p>
                  )}
                  {pointed(p.placement) && (
                    <div className="flex flex-wrap items-center gap-2" data-testid="seq-piece-moment">
                      <button type="button" disabled={busy} onClick={() => setPoint(p.key, (p.atMs ?? 0) - 1000)} className={clsx(buttonClass('secondary', 'sm'), 'h-11 w-11 px-0')} aria-label="One second earlier">
                        <Minus className="size-4" aria-hidden="true" />
                      </button>
                      <span className="tabular-nums text-meta text-ink-900">{formatDuration(p.atMs ?? 0)}</span>
                      <button type="button" disabled={busy} onClick={() => setPoint(p.key, (p.atMs ?? 0) + 1000)} className={clsx(buttonClass('secondary', 'sm'), 'h-11 w-11 px-0')} aria-label="One second later">
                        <Plus className="size-4" aria-hidden="true" />
                      </button>
                      <button type="button" disabled={busy} onClick={() => setPoint(p.key, moment)} className={clsx(buttonClass('secondary', 'sm'), 'h-11')} data-testid="seq-piece-set-moment">
                        Use {formatDuration(moment)}
                      </button>
                    </div>
                  )}
                  {camera && retaking === p.key && (
                    <TakeCapture
                      original={original}
                      photos={false}
                      videos
                      showOriginal={p.placement === 'alongside'}
                      videoLabel="Record again"
                      onFile={(file, meta) => addClip(p.placement, file, meta?.durationMs ?? 0, p.key)}
                    />
                  )}
                  <div className="flex flex-wrap gap-2">
                    {p.clip ? (
                      <>
                        {videos && camera && (
                          <button type="button" disabled={busy} onClick={() => setRetaking(retaking === p.key ? null : p.key)} className={clsx(buttonClass('secondary', 'sm'), 'h-11')} data-testid="seq-piece-retake">
                            <RefreshCw className="size-4" aria-hidden="true" /> {retaking === p.key ? 'Keep this one' : 'Retake'}
                          </button>
                        )}
                        {videos && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => {
                              filePlacement.current = { placement: p.placement, key: p.key }
                              fileInput.current?.click()
                            }}
                            className={clsx(buttonClass('secondary', 'sm'), 'h-11')}
                          >
                            <FileVideo className="size-4" aria-hidden="true" /> Replace with a file
                          </button>
                        )}
                      </>
                    ) : (
                      <button type="button" disabled={busy} onClick={() => setWriting({ placement: p.placement, key: p.key, text: p.text ?? '' })} className={clsx(buttonClass('secondary', 'sm'), 'h-11')} data-testid="seq-piece-edit">
                        <Type className="size-4" aria-hidden="true" /> Edit
                      </button>
                    )}
                    {!pointed(p.placement) && (
                      <>
                        <button type="button" disabled={busy || first} onClick={() => move(p.key, -1)} className={clsx(buttonClass('secondary', 'sm'), 'h-11 w-11 px-0')} aria-label="Move earlier" data-testid="seq-piece-up">
                          <ArrowUp className="size-4" aria-hidden="true" />
                        </button>
                        <button type="button" disabled={busy || last} onClick={() => move(p.key, 1)} className={clsx(buttonClass('secondary', 'sm'), 'h-11 w-11 px-0')} aria-label="Move later" data-testid="seq-piece-down">
                          <ArrowDown className="size-4" aria-hidden="true" />
                        </button>
                      </>
                    )}
                    <button type="button" disabled={busy} onClick={() => remove(p.key)} className={clsx(buttonClass('secondary', 'sm'), 'h-11')} data-testid="seq-piece-delete">
                      <Trash2 className="size-4" aria-hidden="true" /> Delete
                    </button>
                  </div>
                </li>
              )
            })}
          </ol>
        )}
      </div>

      {pieces.length > 0 && problems.length > 0 && (
        <ul className="grid gap-1 text-meta text-danger" data-testid="seq-problems">
          {problems.map((p) => (
            <li key={p}>{PROBLEM_TEXT[p]}</li>
          ))}
        </ul>
      )}

      <div>
        <label htmlFor={captionId} className="text-meta font-semibold text-ink-700">
          What's your reaction about?
        </label>
        <textarea
          id={captionId}
          ref={captionMention.ref}
          value={caption}
          maxLength={2000}
          rows={2}
          readOnly={busy}
          onChange={(e) => {
            setCaption(e.target.value)
            captionMention.track(e.target)
          }}
          onSelect={(e) => captionMention.track(e.currentTarget)}
          className="mt-1 block w-full rounded-xl border border-hairline bg-card p-2 text-body text-ink-900"
          data-testid="seq-caption"
        />
        {captionMention.suggestions}
      </div>

      {preview && pieces.length > 0 && (
        <div className="grid gap-2" data-testid="seq-preview">
          <SequencePlayer
            original={playerOriginal}
            pieces={ordered.map((p) => ({ placement: p.placement, atMs: p.atMs ?? null, text: p.clip ? null : (p.text ?? ''), clipSrc: p.clip?.url ?? null, durationMs: p.clip?.durationMs || null }))}
            creditName={original.author.displayName}
            autoStart
          />
          <button type="button" onClick={() => setPreview(false)} className={clsx(buttonClass('secondary', 'sm'), 'h-11 justify-self-start')}>
            <X className="size-4" aria-hidden="true" /> Close preview
          </button>
        </div>
      )}

      {phase.kind === 'uploading' && (
        <p role="status" className="text-meta text-ink-700" data-testid="seq-status">
          Sending clip {phase.n} of {phase.of}… {phase.percent}%
        </p>
      )}
      {phase.kind === 'posting' && (
        <p role="status" className="text-meta text-ink-700" data-testid="seq-status">
          Sharing your reaction…
        </p>
      )}
      {phase.kind === 'failed' && (
        <p role="alert" className="text-meta text-danger" data-testid="seq-error">
          {phase.message} Your pieces are kept: try again when you're ready.
        </p>
      )}

      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={busy || pieces.length === 0 || problems.length > 0} onClick={() => setPreview(true)} className={clsx(buttonClass('secondary', 'sm'), 'h-11')} data-testid="seq-preview-open">
          <Eye className="size-4" aria-hidden="true" /> Preview the whole reaction
        </button>
        <button
          type="button"
          disabled={busy || pieces.length === 0 || problems.length > 0 || caption.trim() === ''}
          onClick={() => void publish()}
          className={clsx(buttonClass('primary', 'sm'), 'ml-auto h-11 px-5')}
          data-testid="seq-publish"
        >
          {busy ? 'Publishing…' : phase.kind === 'failed' ? 'Try again' : 'Share reaction'}
        </button>
      </div>
      <p className="text-caption text-sp-muted">
        Viewers see one video. Your clips are stored as your own; the original stays with its creator, credited, and is never copied.
      </p>
    </div>
  )
}
