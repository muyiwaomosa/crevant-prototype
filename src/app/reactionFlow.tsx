import clsx from 'clsx'
import { UploadBadge } from './uploadBadge'
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { ArrowLeft, RotateCcw, Trash2, Upload } from 'lucide-react'
import { buttonClass } from '../components/ui'
import { AppApiError, messageFor, newRequestId, type ReactionOriginal, type SequencePieceInput } from './api'
import { useAppApi } from './AppApiContext'
import { ConfirmSheet } from './confirm'
import { OriginalCard, TakeOriginalHero } from './reactions'
import { ReactionModes, firstName, originalNoun, type ReactionHow } from './reactionChooser'
import { ReactionPlayer, immersiveAspect, type Corner, type PlayerOriginal004B } from './reactionPlayer'
import { UPLOAD_ALIGNMENT, WRITE_SHOW_AT } from './reactionQuestions'
import { RecordReaction, type RecordedClip, type RecorderPolicy } from './reactionRecorder'
import { clock, encodePieces, pieceInputs, reactionTimeline, spokenTime } from './reactionTimeline'
import { MAX_TEXT } from './takeSequence'
import { REACTION_MAX_SECONDS, prepareAndUpload } from './videoPrep'
import { useVideoLinks } from './video'
import { useKeyboardInset } from './media'
import { useDesignV2On } from './designV2'
import { useMentionField } from './mentionSuggest'
import { useFeaturesState } from './onboarding'
import { ReactionPointsNote, SplitpostReactionIcon, useReactionIdentityOn, useReactionPointsNoteShown } from './reactionIcon'
import { ReactionCoverRow, useReactionCover } from './reactionCover'
import { PERMANENCE_COPY, PermanenceOfferNotice, usePermanenceOffered } from './reactionPermanence'

/**
 * SP-PRODUCT-004B (take_v2): the reaction screens behind the chooser. Record (camera, then the preview), Upload (the
 * picker, then one alignment control) and Write (a text box, optionally shown at a moment of the original). All end
 * in the same Share reaction and the same confirmation.
 *
 * Publishing uses the existing calls only: with take_sequencing on, a recorded or uploaded video is stored as a
 * sequenced take (app_create_sequenced_reaction: each clip through the ordinary video pipeline and its checks, the
 * pieces placed against the original, once per request id); without it, one recording or upload is an ordinary video
 * reaction (app_create_reaction), and a written one is always an ordinary reaction unless it is shown at a moment.
 */

export type FlowOptions = {
  /** take_sequencing on (and the call there): segments join and the original plays in sync. */
  joining: boolean
  policy?: RecorderPolicy
  uploadAlignment?: boolean
  writeShowAt?: boolean
  /**
   * SP-PRODUCT-005C (reaction_permanence): the server said a reaction published now on this original may keep it
   * (PostReactionInfo.permanenceOffered). Only with the switch on does the publish step offer the choice.
   */
  permanenceOffered?: boolean
}

type Phase = { kind: 'idle' } | { kind: 'uploading'; n: number; of: number; percent: number } | { kind: 'posting' } | { kind: 'failed'; message: string; retry?: boolean }

/** SP-PRODUCT-005C: the acceptance refusals that mean the offer is gone (the reaction can still be published without it). */
const OFFER_GONE = new Set(['permanence_not_offered', 'not_available'])
/** The acceptance was refused because the offer is gone: said once, without "Try again". */
class OfferGone extends Error {
  constructor(public cause: AppApiError) {
    super(cause.code)
  }
}

/** Uploads clips (reusing any already uploaded on an earlier try) and publishes, once per request id. */
function usePublisher(original: ReactionOriginal) {
  const api = useAppApi()
  const [phase, setPhase] = useState<Phase>({ kind: 'idle' })
  const uploaded = useRef(new Map<File, string>())
  const requestId = useRef(newRequestId())
  // SP-PRODUCT-005C: the request id the author accepted permanence for, and whether the offer was withdrawn meanwhile.
  const acceptedFor = useRef<string | null>(null)
  const [offerGone, setOfferGone] = useState(false)
  const busy = phase.kind === 'uploading' || phase.kind === 'posting'
  async function upload(files: File[]): Promise<string[]> {
    const ids: string[] = []
    for (let i = 0; i < files.length; i++) {
      const f = files[i]
      const known = uploaded.current.get(f)
      if (known) {
        ids.push(known)
        continue
      }
      setPhase({ kind: 'uploading', n: i + 1, of: files.length, percent: 0 })
      const r = await prepareAndUpload(api, f, 'post', {
        stage: () => undefined,
        progress: (x) => setPhase({ kind: 'uploading', n: i + 1, of: files.length, percent: Math.round(x * 100) }),
      })
      uploaded.current.set(f, r.uploadId)
      ids.push(r.uploadId)
    }
    return ids
  }
  async function run(go: () => Promise<string>, onShared: (id: string) => void) {
    if (busy) return
    try {
      const id = await go()
      setPhase({ kind: 'idle' })
      onShared(id)
    } catch (e) {
      setPhase(e instanceof OfferGone ? { kind: 'failed', message: messageFor(e.cause), retry: false } : { kind: 'failed', message: messageFor(e) })
    }
  }
  /**
   * SP-PRODUCT-005C: the author's choice, made before the reaction is published with this same request id. Keep: the
   * acceptance is recorded for this request id (app_accept_reaction_permanence). Don't keep: nothing is recorded, and if
   * an earlier try accepted for this request id, a new request id is used so that acceptance is never applied.
   */
  async function choose(keep: boolean) {
    if (keep) {
      try {
        await api.acceptReactionPermanence!(original.id, requestId.current)
      } catch (e) {
        if (e instanceof AppApiError && OFFER_GONE.has(e.code)) {
          setOfferGone(true)
          throw new OfferGone(e)
        }
        throw e
      }
      acceptedFor.current = requestId.current
    } else if (acceptedFor.current === requestId.current) {
      requestId.current = newRequestId()
      acceptedFor.current = null
    }
  }
  const sequence = async (body: string, pieces: SequencePieceInput[]) => {
    setPhase({ kind: 'posting' })
    return api.createSequencedReaction!(original.id, body, requestId.current, pieces)
  }
  const single = async (body: string, uploadId?: string) => {
    setPhase({ kind: 'posting' })
    return api.createReaction!(original.id, body, requestId.current, uploadId ? { uploadId } : null)
  }
  return { phase, busy, upload, run, sequence, single, choose, offerGone, reset: () => (requestId.current = newRequestId()) }
}

function Progress({ phase }: { phase: Phase }) {
  if (phase.kind === 'idle') return null
  if (phase.kind === 'failed')
    return (
      <p role="alert" className="text-meta font-semibold text-danger" data-testid="reaction-share-error">
        {phase.message}
        {phase.retry === false ? '' : ' Try again.'}
      </p>
    )
  // Founder decision (Dec 17): the Splitpost badge fills its ring while the reaction uploads.
  return (
    <div className="flex items-center gap-3">
      <UploadBadge value={phase.kind === 'uploading' ? phase.percent / 100 : null} label="Sharing your reaction" size={44} testId="reaction-share-badge" />
      <p role="status" className="text-meta text-text-secondary" data-testid="reaction-share-progress">
        {phase.kind === 'uploading' ? `Sharing your reaction… ${phase.of > 1 ? `part ${phase.n} of ${phase.of}, ` : ''}${phase.percent}%` : 'Sharing your reaction…'}
      </p>
    </div>
  )
}

function Caption({ value, onChange, required, rows = 2 }: { value: string; onChange: (v: string) => void; required: boolean; rows?: number }) {
  const id = useId()
  // SP-PRODUCT-005 B3: the caption becomes the reaction's text, so @ offers people as in the composer.
  const mention = useMentionField(value, onChange, useFeaturesState()?.mentions === true)
  return (
    <div className="grid gap-1">
      <label htmlFor={id} className="text-meta font-semibold text-text-primary">
        {required ? 'Caption' : 'Caption (optional)'}
      </label>
      <textarea
        id={id}
        ref={mention.ref}
        value={value}
        onChange={(e) => {
          onChange(e.target.value)
          mention.track(e.target)
        }}
        onSelect={(e) => mention.track(e.currentTarget)}
        rows={rows}
        maxLength={2000}
        placeholder="Say something about your reaction…"
        aria-describedby={required ? `${id}-need` : undefined}
        className="w-full rounded-2xl border border-field-edge bg-surface-card px-3.5 py-2.5 text-body text-text-primary"
        data-testid="reaction-caption"
      />
      {mention.suggestions}
      {required && (
        <p id={`${id}-need`} className="text-caption text-text-secondary">
          A few words are needed to share a reaction that plays with the original.
        </p>
      )}
    </div>
  )
}

const shareClass = clsx(buttonClass('primary', 'lg'), 'min-h-[52px] w-full')

/**
 * Share reaction, or, when permanence is offered (SP-PRODUCT-005C, reaction_permanence on and the creator opted in),
 * the design's two choices beneath its notice: "Publish and keep the original" and "Publish without keeping it".
 * Either publishes; only the first records the acceptance. Without the offer, exactly today's Share reaction.
 */
function ShareButtons({
  offered,
  name,
  ready,
  onShare,
  describedBy,
  offerId,
  notice = true,
}: {
  offered: boolean
  name: string
  ready: boolean
  onShare: (keep?: boolean) => void
  /** The points note's id while it is shown. */
  describedBy?: string
  offerId: string
  /** The notice is shown here (false: the caller shows it elsewhere, with PermanenceOfferNotice and the same id). */
  notice?: boolean
}) {
  if (!offered)
    return (
      <button type="button" onClick={() => onShare()} disabled={!ready} className={shareClass} aria-describedby={describedBy} data-testid="reaction-share">
        Share reaction
      </button>
    )
  return (
    <div className="grid gap-2" role="group" aria-label="Publish your reaction" data-testid="permanence-choice">
      {notice && <PermanenceOfferNotice name={name} id={offerId} />}
      <button
        type="button"
        onClick={() => onShare(true)}
        disabled={!ready}
        className={shareClass}
        aria-describedby={[offerId, describedBy].filter(Boolean).join(' ')}
        data-testid="reaction-share-keep"
      >
        {PERMANENCE_COPY.keep}
      </button>
      <button
        type="button"
        onClick={() => onShare(false)}
        disabled={!ready}
        className={clsx(buttonClass('secondary', 'lg'), 'min-h-12 w-full')}
        aria-describedby={describedBy}
        data-testid="reaction-share-without"
      >
        {PERMANENCE_COPY.dontKeep}
      </button>
    </div>
  )
}
/**
 * Write: how far a field keeps clear of the bottom when it is scrolled to (focus, or "Show at" turned on): Share
 * reaction's bar (about 70 px) over the app's floating bar (92 px from the bottom, as Create's toolbar) on phones.
 */
const CLEAR_OF_SHARE = 'scroll-mb-[calc(env(safe-area-inset-bottom)+172px)] desk:scroll-mb-20'

/**
 * The original as the reaction player shows it (its links are read here), with its own shape, as the reaction's page
 * gives it (RecordedReaction): the preview is what others will see, so a landscape original is framed as landscape
 * there too, never as a portrait.
 */
function usePlayerOriginal(original: ReactionOriginal): PlayerOriginal004B {
  const isVideo = original.media?.kind === 'video'
  const links = useVideoLinks(isVideo ? original.id : null)
  return isVideo && original.media?.kind === 'video'
    ? { kind: 'video', src: links?.src ?? null, poster: links?.poster ?? null, durationMs: original.media.durationMs, aspect: immersiveAspect(original.media.width, original.media.height) }
    : { kind: 'still', node: <p className="line-clamp-6 whitespace-pre-wrap">{original.body}</p> }
}

export function ReactionFlow({
  how,
  original,
  options,
  onShared,
  onCancel,
  onSwitch,
  canUpload,
  ways: given,
}: {
  how: ReactionHow
  original: ReactionOriginal
  options: FlowOptions
  onShared: (id: string) => void
  onCancel: () => void
  onSwitch: (how: ReactionHow) => void
  canUpload: boolean
  /** Which ways are open (Record, Upload, Write); without it, Record and Write are, and Upload as canUpload says. */
  ways?: Record<ReactionHow, boolean>
}) {
  const ways = given ?? { record: true, upload: canUpload, write: true }
  // Record, Upload and Write, the current one marked: at the bottom over the camera, under the heading elsewhere.
  const modes = (tone: 'media' | 'page') => <ReactionModes current={how} ways={ways} onSwitch={onSwitch} tone={tone} />
  if (how === 'record')
    return <RecordFlow original={original} options={options} onShared={onShared} onCancel={onCancel} onSwitch={onSwitch} canUpload={canUpload} modes={modes('media')} />
  if (how === 'upload') return <UploadReaction original={original} options={options} onShared={onShared} onCancel={onCancel} modes={modes('page')} />
  return <WriteReaction original={original} options={options} onShared={onShared} onCancel={onCancel} modes={modes('page')} />
}

// ---------------------------------------------------------------------------------------------------------------------
// Record, then preview.

function RecordFlow({
  original,
  options,
  onShared,
  onCancel,
  onSwitch,
  canUpload,
  modes,
}: {
  original: ReactionOriginal
  options: FlowOptions
  onShared: (id: string) => void
  onCancel: () => void
  onSwitch: (how: ReactionHow) => void
  canUpload: boolean
  modes?: ReactNode
}) {
  const [clips, setClips] = useState<RecordedClip[]>([])
  const [corner, setCorner] = useState<Corner>('top-right')
  const [previewing, setPreviewing] = useState(false)
  const [originalAt, setOriginalAt] = useState(0)
  const [generation, setGeneration] = useState(0)
  useEffect(() => () => clips.forEach((c) => URL.revokeObjectURL?.(c.url)), []) // eslint-disable-line react-hooks/exhaustive-deps
  if (previewing && clips.length > 0)
    return (
      <RecordPreview
        original={original}
        clips={clips}
        corner={corner}
        joining={options.joining}
        permanenceOffered={options.permanenceOffered}
        onBack={() => setPreviewing(false)}
        onRetake={() => {
          clips.forEach((c) => URL.revokeObjectURL?.(c.url))
          setClips([])
          setOriginalAt(0)
          setGeneration((g) => g + 1)
          setPreviewing(false)
        }}
        onDiscard={onCancel}
        onShared={onShared}
      />
    )
  return (
    <RecordReaction
      key={generation}
      original={original}
      joining={options.joining}
      clips={clips}
      onClips={setClips}
      corner={corner}
      onCorner={setCorner}
      resumeAtMs={originalAt}
      policy={options.policy}
      onDone={(c, at) => {
        setClips(c)
        setOriginalAt(at)
        setPreviewing(true)
      }}
      onClose={onCancel}
      onUpload={canUpload ? () => onSwitch('upload') : undefined}
      onWrite={() => onSwitch('write')}
      modes={modes}
    />
  )
}

function RecordPreview({
  original,
  clips,
  corner,
  joining,
  permanenceOffered,
  onBack,
  onRetake,
  onDiscard,
  onShared,
}: {
  original: ReactionOriginal
  clips: RecordedClip[]
  corner: Corner
  joining: boolean
  permanenceOffered?: boolean
  onBack: () => void
  onRetake: () => void
  onDiscard: () => void
  onShared: (id: string) => void
}) {
  const pub = usePublisher(original)
  const titleId = useId()
  const noteId = useId()
  const identity = useReactionIdentityOn()
  const noteShown = useReactionPointsNoteShown()
  const heading = useRef<HTMLHeadingElement>(null)
  // A full-screen dialog: focus starts on its heading (the camera's Done that opened it is gone). In a layout effect, so
  // focus moves in the same commit that shows the dialog: the camera's Done opens it after an await, and a passive
  // effect could run a frame later, leaving focus on the page body while the dialog is already on screen.
  useLayoutEffect(() => heading.current?.focus({ preventScroll: true }), [])
  const keyboard = useKeyboardInset()
  const [caption, setCaption] = useState('')
  const [confirm, setConfirm] = useState<'retake' | 'discard' | null>(null)
  const cover = useReactionCover()
  const originalMs = original.media?.kind === 'video' ? original.media.durationMs : null
  const encoded = useMemo(() => encodePieces(clips, originalMs), [clips, originalMs])
  const timeline = useMemo(
    () => reactionTimeline((encoded ?? []).map((e, i) => ({ placement: e.placement, atMs: e.atMs ?? null, durationMs: clips[i].durationMs })), originalMs),
    [encoded, clips, originalMs],
  )
  const playerOriginal = usePlayerOriginal(original)
  const name = firstName(original.author.displayName)
  const required = joining
  const ready = !pub.busy && (!required || caption.trim() !== '') && (!joining || encoded !== null)
  // SP-PRODUCT-005C: the permanence choice, only when offered.
  const offered = usePermanenceOffered(permanenceOffered) && !pub.offerGone
  const offerId = useId()
  function share(keep?: boolean) {
    if (!ready) return
    void pub.run(async () => {
      if (keep !== undefined) await pub.choose(keep)
      const ids = await pub.upload(clips.map((c) => c.file))
      await cover.send(ids[0])
      if (!joining) return pub.single(caption.trim(), ids[0])
      const pieces = pieceInputs(clips, originalMs, ids)
      if (!pieces) throw new Error('pieces')
      return pub.sequence(caption.trim(), pieces)
    }, onShared)
  }
  // Full screen, like the camera before it: every control (Back, the player, Caption, Share, Retake, Discard) is on
  // screen without scrolling, down to a 360 x 640 phone. With the keyboard up the screen ends at the keyboard, so the
  // caption and Share reaction stay visible (the player gets smaller; it scrolls only if there is no room at all).
  return createPortal(
    <section
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      className="fixed inset-x-0 top-0 z-50 h-dvh overflow-y-auto overscroll-contain bg-surface-page text-text-primary"
      style={keyboard > 0 ? { height: `calc(100dvh - ${keyboard}px)` } : undefined}
      data-testid="reaction-preview"
    >
      <div className="mx-auto flex min-h-full w-full max-w-md flex-col gap-2.5 px-4 pb-[max(12px,env(safe-area-inset-bottom))] pt-[max(12px,env(safe-area-inset-top))]">
      <div className="flex shrink-0 items-center gap-2">
        <button type="button" onClick={onBack} className="grid size-11 place-items-center rounded-full bg-surface-inset text-text-primary" aria-label="Back to the camera" data-testid="reaction-preview-back">
          <ArrowLeft className="size-5" aria-hidden="true" />
        </button>
        <h1 id={titleId} ref={heading} tabIndex={-1} className="flex items-center gap-2 font-display text-title font-extrabold text-text-primary outline-none">
          {identity && <SplitpostReactionIcon className="size-6" />}
          Preview
        </h1>
      </div>
      <p className={clsx('shrink-0 text-caption text-text-secondary', keyboard > 0 && 'sr-only')}>
        {joining ? `This is exactly what others will see: your reaction with ${name}'s ${originalNoun(original.media)} in sync.` : `Others will see your video with ${name}'s post credited below it.`}
      </p>
      {joining ? (
        <ReactionPlayer
          clips={clips.map((c) => c.url)}
          timeline={timeline}
          original={playerOriginal}
          creditName={original.author.displayName}
          label={`Your reaction to ${original.author.displayName}'s ${originalNoun(original.media)}`}
          corner={corner}
          fill
          identity={identity}
        />
      ) : (
        <>
          {/* The video takes the room left (it never pushes the controls off screen). */}
          <div className="relative min-h-[160px] flex-1">
            <video src={clips[0].url} controls playsInline className="absolute inset-0 h-full w-full rounded-media bg-surface-media object-contain" data-testid="reaction-preview-video" />
          </div>
          <div className="shrink-0">
            <OriginalCard original={original} linked={false} />
          </div>
        </>
      )}
      <div className="grid shrink-0 gap-2.5">
      <ReactionCoverRow clip={clips[0].file} cover={cover} disabled={pub.busy} />
      <Caption value={caption} onChange={setCaption} required={required} rows={1} />
      {/* SP-PRODUCT-005B: how eligible creator points are shared, only while live_points and reaction_identity are on. */}
      <ReactionPointsNote originalName={original.author.displayName} id={noteId} />
      <Progress phase={pub.phase} />
      <ShareButtons offered={offered} name={original.author.displayName} ready={ready} onShare={share} describedBy={noteShown ? noteId : undefined} offerId={offerId} />
      <div className="grid grid-cols-2 gap-2">
        <button type="button" onClick={() => setConfirm('retake')} disabled={pub.busy} className={clsx(buttonClass('secondary', 'lg'), 'min-h-12')} data-testid="reaction-retake">
          <RotateCcw className="size-4" aria-hidden="true" /> Retake
        </button>
        <button type="button" onClick={() => setConfirm('discard')} disabled={pub.busy} className={clsx(buttonClass('secondary', 'lg'), 'min-h-12')} data-testid="reaction-discard-preview">
          <Trash2 className="size-4" aria-hidden="true" /> Discard
        </button>
      </div>
      <ConfirmSheet
        open={confirm === 'retake'}
        title="Start over?"
        description="Your recording will be removed."
        confirmLabel="Start over"
        busyLabel="Starting over…"
        onConfirm={async () => onRetake()}
        onClose={() => setConfirm(null)}
        testId="reaction-retake-confirm"
      />
      <ConfirmSheet
        open={confirm === 'discard'}
        title="Discard this reaction?"
        description="Your recording will be removed and nothing is shared."
        confirmLabel="Discard"
        busyLabel="Discarding…"
        onConfirm={async () => onDiscard()}
        onClose={() => setConfirm(null)}
        testId="reaction-discard-confirm"
      />
      </div>
      </div>
    </section>,
    document.body,
  )
}

// ---------------------------------------------------------------------------------------------------------------------
// Upload a reaction.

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

export function UploadReaction({
  original,
  options,
  onShared,
  onCancel,
  measure = clipLength,
  modes,
}: {
  original: ReactionOriginal
  options: FlowOptions
  onShared: (id: string) => void
  onCancel: () => void
  /** How a chosen video's length is read (tests pass their own). */
  measure?: (url: string) => Promise<number>
  /** Record, Upload and Write, under the heading. */
  modes?: ReactNode
}) {
  const pub = usePublisher(original)
  const input = useRef<HTMLInputElement>(null)
  const sliderId = useId()
  const noteId = useId()
  const identity = useReactionIdentityOn()
  const noteShown = useReactionPointsNoteShown()
  const [chosen, setChosen] = useState<{ file: File; url: string; durationMs: number } | null>(null)
  const cover = useReactionCover()
  const [problem, setProblem] = useState<string | null>(null)
  const [startAt, setStartAt] = useState(0)
  const [caption, setCaption] = useState('')
  const name = firstName(original.author.displayName)
  const originalMs = original.media?.kind === 'video' ? original.media.durationMs : null
  const synced = options.joining && originalMs !== null
  const align = synced && (options.uploadAlignment ?? UPLOAD_ALIGNMENT)
  const playerOriginal = usePlayerOriginal(original)
  // The phone's picker opens straight away (where the browser allows it without a further tap; otherwise the button).
  useEffect(() => {
    try {
      input.current?.click()
    } catch {
      // The button below opens it.
    }
  }, [])
  useEffect(() => () => void (chosen && URL.revokeObjectURL?.(chosen.url)), [chosen])
  async function pick(file: File | undefined) {
    if (!file) return
    if (!file.type.startsWith('video/')) return setProblem('Choose a video. Photos and other files can’t be a video reaction.')
    const url = typeof URL.createObjectURL === 'function' ? URL.createObjectURL(file) : `blob:${file.name}`
    const ms = await measure(url)
    if (ms > REACTION_MAX_SECONDS * 1000) {
      URL.revokeObjectURL?.(url)
      return setProblem('This video is longer than 5 minutes. Choose a shorter one.')
    }
    setProblem(null)
    setStartAt(0)
    pub.reset()
    setChosen({ file, url, durationMs: ms || 1000 })
  }
  const required = synced
  const ready = chosen !== null && !pub.busy && (!required || caption.trim() !== '')
  // SP-PRODUCT-005C: the permanence choice, only when offered.
  const offered = usePermanenceOffered(options.permanenceOffered) && !pub.offerGone
  const offerId = useId()
  function share(keep?: boolean) {
    if (!ready || !chosen) return
    void pub.run(async () => {
      if (keep !== undefined) await pub.choose(keep)
      const [id] = await pub.upload([chosen.file])
      await cover.send(id)
      if (!synced) return pub.single(caption.trim(), id)
      return pub.sequence(caption.trim(), [{ placement: 'alongside', at_ms: Math.min(startAt, originalMs!), upload_id: id }])
    }, onShared)
  }
  const timeline = useMemo(
    () => reactionTimeline(chosen ? [{ placement: 'alongside', atMs: startAt, durationMs: chosen.durationMs }] : [], originalMs),
    [chosen, startAt, originalMs],
  )
  return (
    <div className="mx-auto grid w-full max-w-md gap-3" data-testid="reaction-upload">
      <div className="flex items-center gap-2">
        <button type="button" onClick={onCancel} className="grid size-11 place-items-center rounded-full bg-surface-inset text-text-primary" aria-label="Back" data-testid="reaction-upload-back">
          <ArrowLeft className="size-5" aria-hidden="true" />
        </button>
        <h1 className="flex items-center gap-2 font-display text-title font-extrabold text-text-primary">
          {identity && <SplitpostReactionIcon className="size-6" />}
          Upload a reaction
        </h1>
      </div>
      {modes}
      <input ref={input} type="file" accept="video/*" className="sr-only" tabIndex={-1} aria-hidden="true" onChange={(e) => void pick(e.target.files?.[0])} data-testid="reaction-upload-input" />
      {problem && (
        <p role="alert" className="text-meta font-semibold text-danger" data-testid="reaction-upload-problem">
          {problem}
        </p>
      )}
      {!chosen ? (
        <button type="button" onClick={() => input.current?.click()} className={shareClass} data-testid="reaction-upload-choose">
          <Upload className="size-4" aria-hidden="true" /> Choose a video
        </button>
      ) : (
        <>
          {synced ? (
            <ReactionPlayer
              clips={[chosen.url]}
              timeline={timeline}
              original={playerOriginal}
              creditName={original.author.displayName}
              label={`Your reaction to ${original.author.displayName}'s video`}
              identity={identity}
            />
          ) : (
            <>
              <video src={chosen.url} controls playsInline className="block aspect-[9/16] max-h-[60dvh] w-full rounded-media bg-surface-media object-contain" data-testid="reaction-upload-video" />
              <OriginalCard original={original} linked={false} />
            </>
          )}
          {align && (
            <div className="grid gap-1.5 rounded-media bg-surface-inset p-3" data-testid="reaction-upload-align">
              <label htmlFor={sliderId} className="text-meta font-semibold text-text-primary">
                Where should {name}&apos;s video start?
              </label>
              <input
                id={sliderId}
                type="range"
                min={0}
                max={Math.max(0, Math.floor((originalMs ?? 0) / 1000) * 1000)}
                step={1000}
                value={startAt}
                onChange={(e) => setStartAt(Number(e.currentTarget.value))}
                aria-valuetext={startAt === 0 ? 'From the start, together with your video' : `From ${spokenTime(startAt)} into ${name}'s video`}
                className="h-11 w-full accent-accent"
                data-testid="reaction-upload-start"
              />
              <p className="text-meta text-text-secondary" aria-hidden="true">
                {startAt === 0 ? 'From the start: both start together' : `From ${clock(startAt)} of ${name}'s video`}
              </p>
              <p className="text-caption text-text-secondary">Play to check they line up. Others will see them exactly like this.</p>
            </div>
          )}
          <ReactionCoverRow clip={chosen.file} cover={cover} disabled={pub.busy} />
          <Caption value={caption} onChange={setCaption} required={required} />
          <ReactionPointsNote originalName={original.author.displayName} id={noteId} />
          <Progress phase={pub.phase} />
          <ShareButtons offered={offered} name={original.author.displayName} ready={ready} onShare={share} describedBy={noteShown ? noteId : undefined} offerId={offerId} />
          <button type="button" onClick={() => input.current?.click()} disabled={pub.busy} className={clsx(buttonClass('ghost', 'lg'), 'min-h-12 w-full')} data-testid="reaction-upload-again">
            Choose a different video
          </button>
        </>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------------------------------------------------
// Write a reaction.

export function WriteReaction({
  original,
  options,
  onShared,
  onCancel,
  modes,
}: {
  original: ReactionOriginal
  options: FlowOptions
  onShared: (id: string) => void
  onCancel: () => void
  /** Record, Upload and Write, under the heading. */
  modes?: ReactNode
}) {
  const pub = usePublisher(original)
  const textId = useId()
  const atId = useId()
  const noteId = useId()
  const identity = useReactionIdentityOn()
  const noteShown = useReactionPointsNoteShown()
  const [text, setText] = useState('')
  const [showAt, setShowAt] = useState<number | null>(null)
  // SP-PRODUCT-005 B3: a written reaction's words are its text, so @ offers people as in the composer.
  const writeMention = useMentionField(text, setText, useFeaturesState()?.mentions === true)
  const keyboard = useKeyboardInset()
  const v2 = useDesignV2On()
  const atRef = useRef<HTMLDivElement>(null)
  const turnedOn = useRef(false)
  // Turning "Show at" on brings the whole block, slider included, into view above Share reaction.
  useEffect(() => {
    if (showAt === null) {
      turnedOn.current = false
      return
    }
    if (turnedOn.current) return
    turnedOn.current = true
    atRef.current?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' })
  }, [showAt])
  const name = firstName(original.author.displayName)
  const originalMs = original.media?.kind === 'video' ? original.media.durationMs : null
  const timed = (options.writeShowAt ?? WRITE_SHOW_AT) && options.joining && originalMs !== null
  const length = [...text.trim()].length
  const left = MAX_TEXT - length
  const ready = !pub.busy && length > 0 && left >= 0
  // SP-PRODUCT-005C: the permanence choice, only when offered (its notice sits above the bar, the buttons in it).
  const offered = usePermanenceOffered(options.permanenceOffered) && !pub.offerGone
  const offerId = useId()
  function share(keep?: boolean) {
    if (!ready) return
    const body = text.trim()
    void pub.run(async () => {
      if (keep !== undefined) await pub.choose(keep)
      return timed && showAt !== null ? pub.sequence(body, [{ placement: 'alongside', at_ms: Math.min(showAt, originalMs!), text: body }]) : pub.single(body)
    }, onShared)
  }
  return (
    <div className="mx-auto grid w-full max-w-md gap-3" data-testid="reaction-write">
      <div className="flex items-center gap-2">
        <button type="button" onClick={onCancel} className="grid size-11 place-items-center rounded-full bg-surface-inset text-text-primary" aria-label="Back" data-testid="reaction-write-back">
          <ArrowLeft className="size-5" aria-hidden="true" />
        </button>
        <h1 className="flex items-center gap-2 font-display text-title font-extrabold text-text-primary">
          {identity && <SplitpostReactionIcon className="size-6" />}
          Write a reaction
        </h1>
      </div>
      {modes}
      <TakeOriginalHero original={original} />
      <p className="text-caption text-text-secondary">Original, credited on your reaction</p>
      <div className="grid gap-1">
        <label htmlFor={textId} className="text-subhead font-bold text-text-primary">
          Your reaction
        </label>
        <textarea
          id={textId}
          ref={writeMention.ref}
          value={text}
          onChange={(e) => {
            setText(e.target.value)
            writeMention.track(e.target)
          }}
          onSelect={(e) => writeMention.track(e.currentTarget)}
          rows={4}
          className={clsx('w-full rounded-2xl border border-field-edge bg-surface-card px-3.5 py-2.5 text-body text-text-primary', CLEAR_OF_SHARE)}
          aria-describedby={`${textId}-count`}
          data-testid="reaction-write-text"
        />
        {writeMention.suggestions}
        <p id={`${textId}-count`} className={clsx('text-right text-caption tabular-nums', left < 0 ? 'font-semibold text-danger' : 'text-text-secondary')} data-testid="reaction-write-count">
          {length} / {MAX_TEXT}
        </p>
        {/* Said only near the limit, not on every key. */}
        <p className="sr-only" aria-live="polite">
          {left < 0 ? `${-left} characters over the limit` : left <= 20 ? `${left} characters left` : ''}
        </p>
      </div>
      {timed && (
        <div ref={atRef} className={clsx('grid gap-1.5 rounded-media bg-surface-inset p-3', CLEAR_OF_SHARE)} data-testid="reaction-write-at">
          <label className="flex min-h-11 items-center gap-3 text-meta font-semibold text-text-primary">
            <input type="checkbox" checked={showAt !== null} onChange={(e) => setShowAt(e.target.checked ? 0 : null)} className="size-5 accent-accent" data-testid="reaction-write-at-on" />
            Show at a moment of {name}&apos;s video (optional)
          </label>
          {showAt !== null && (
            <>
              <label htmlFor={atId} className="text-meta text-text-primary">
                Show at {clock(showAt)}
              </label>
              <input
                id={atId}
                type="range"
                min={0}
                max={Math.max(0, Math.floor((originalMs ?? 0) / 1000) * 1000)}
                step={1000}
                value={showAt}
                onChange={(e) => setShowAt(Number(e.currentTarget.value))}
                aria-valuetext={`At ${spokenTime(showAt)}`}
                className="h-11 w-full accent-accent"
                data-testid="reaction-write-at-time"
              />
              <p className="text-caption text-text-secondary">Others see your words over {name}&apos;s video at that moment.</p>
            </>
          )}
        </div>
      )}
      <ReactionPointsNote originalName={original.author.displayName} id={noteId} />
      {offered && <PermanenceOfferNotice name={original.author.displayName} id={offerId} />}
      <Progress phase={pub.phase} />
      {/* Share reaction stays in reach: above the app's floating bar on phones (as Create's toolbar), at the bottom on
          wider screens, and just above the on-screen keyboard while typing. Fields scroll clear of it (CLEAR_OF_SHARE). */}
      <div
        className={clsx('sticky bottom-[calc(env(safe-area-inset-bottom)+92px)] z-50 -mx-1 bg-surface-page px-1 pb-2 pt-2 desk:bottom-0 desk:pb-[max(8px,env(safe-area-inset-bottom))]', v2 && 'tab:bottom-0 tab:pb-[max(8px,env(safe-area-inset-bottom))]')}
        style={keyboard > 0 ? { bottom: keyboard } : undefined}
        data-testid="reaction-write-bar"
      >
        <ShareButtons offered={offered} name={original.author.displayName} ready={ready} onShare={share} describedBy={noteShown ? noteId : undefined} offerId={offerId} notice={false} />
      </div>
    </div>
  )
}
