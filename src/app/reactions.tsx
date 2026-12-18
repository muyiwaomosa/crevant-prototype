import clsx from 'clsx'
import { useEffect, useState, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { MessageSquareQuote } from 'lucide-react'
import { useToast } from '../components/ui'
import { messageFor, type Post, type PostReactionInfo, type ReactionOriginal, type ReactionSetting } from './api'
import { useAppApi } from './AppApiContext'
import { useFeaturesState } from './onboarding'
import { MemberLink, When } from './components'
import { PhotoThumb, PostPhoto } from './media'
import { PostVideo, VideoThumb } from './video'
import { TakeCommentLine } from './conversations'
import { SequencedTake, useTakePieces } from './takeSequenceView'
import { RecordedReaction, WrittenReaction } from './reactionPlayer'
import { isRecordedReaction, isWrittenAtMoment } from './reactionTimeline'
import { ReactionHeaderLine, ReactionSignatureFrame, useReactionIdentityOn } from './reactionIcon'

/**
 * SP-PRODUCT-003 v3.1 Package C: reactions ("React to this", formerly "Add your take"). A take is the member's own post with the post it reacts
 * to embedded by reference: nothing of the original is copied, and it shows only while the original is live and
 * visible. Adding a take needs the switch (reactions); takes already made always show their original, or say it is
 * gone, whatever the switch says. Reactions earn nothing in the live economy.
 */

/** Adding takes is on (the switch, as the app reads it). */
export function useReactionsOn(): boolean {
  return useFeaturesState()?.reactions === true
}
/** The server knows reactions (the migration is applied), so cards may ask about takes; otherwise nothing is read. */
function useReactionsKnown(): boolean {
  return useFeaturesState()?.reactionsAvailable === true
}

// The cards on screen, read in batches like the topic tags (postTopics.tsx): one read per page of cards, kept a minute.
type Store = {
  info: Map<string, { value: PostReactionInfo | null; at: number }>
  request(id: string): void
  forget(id: string): void
  subscribe(fn: () => void): () => void
}
const TTL_MS = 60_000
const RETRY_MS = [1500, 4000, 10_000]
const stores = new WeakMap<object, Store>()
function reactionStore(api: ReturnType<typeof useAppApi>): Store {
  const known = stores.get(api)
  if (known) return known
  const queue = new Set<string>()
  const listeners = new Set<() => void>()
  // SP-PRODUCT-004: a failed read is tried again a few times (1.5, 4 and 10 seconds later), so one dropped request
  // no longer hides React to this until the screen is reopened.
  const failures = new Map<string, number>()
  let timer: ReturnType<typeof setTimeout> | null = null
  const store: Store = {
    info: new Map(),
    request(id) {
      const have = store.info.get(id)
      if (!api.postReactions || queue.has(id) || (have && Date.now() - have.at < TTL_MS)) return
      queue.add(id)
      timer ??= setTimeout(flush, 25)
    },
    forget(id) {
      store.info.delete(id)
    },
    subscribe(fn) {
      listeners.add(fn)
      return () => void listeners.delete(fn)
    },
  }
  async function flush() {
    timer = null
    const ids = [...queue]
    queue.clear()
    try {
      const got = (await api.postReactions?.(ids)) ?? {}
      const at = Date.now()
      for (const id of ids) {
        store.info.set(id, { value: got[id] ?? null, at })
        failures.delete(id)
      }
    } catch {
      // An extra: the card still shows without it, and asks again shortly.
      for (const id of ids) {
        const n = (failures.get(id) ?? 0) + 1
        failures.set(id, n)
        if (n <= RETRY_MS.length) setTimeout(() => store.request(id), RETRY_MS[n - 1])
      }
    }
    for (const fn of listeners) fn()
  }
  stores.set(api, store)
  return store
}

/** What the card needs about takes (null while loading, unknown or before the migration). */
export function usePostReaction(postId: string, active = true): PostReactionInfo | null {
  const api = useAppApi()
  // `active` false: nothing is read (a surface that only needs it while a switch is on).
  const enabled = useReactionsKnown() && active
  const store = reactionStore(api)
  const [, bump] = useState(0)
  useEffect(() => (enabled ? store.subscribe(() => bump((v) => v + 1)) : undefined), [store, enabled])
  useEffect(() => {
    if (enabled) store.request(postId)
  }, [store, postId, enabled])
  return enabled ? (store.info.get(postId)?.value ?? null) : null
}

/** After a take is published, the original's count and "may add a take" are read again. */
export function useForgetReaction(): (postId: string) => void {
  const api = useAppApi()
  return (postId) => reactionStore(api).forget(postId)
}

export const takePath = (postId: string) => `/app/new?take=${encodeURIComponent(postId)}`
export const takesPath = (postId: string) => `/app/post/${encodeURIComponent(postId)}/takes`

/** The original, embedded in a take or above the composer. Opens the original's own page. */
export function OriginalCard({ original, linked = true, framed = false }: { original: ReactionOriginal; linked?: boolean; framed?: boolean }) {
  const thumbPost = { id: original.id, media: original.media } as Post
  const media = original.media?.kind === 'photo' || original.media?.kind === 'video'
  // SP-PRODUCT-005B2 (reaction_identity): inside the signature frame the card drops its own edge and carries a seafoam
  // "Original" label, so the original creator reads apart from the reaction's author at a glance.
  const box = framed ? 'block rounded-xl px-2.5 py-2' : 'block rounded-media border border-card-edge bg-paper px-3.5 py-3'
  const inner = (
    <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-3">
      <div className="min-w-0">
        <p className="truncate text-meta text-sp-muted">
          {framed && (
            <span className="mr-1.5 rounded-full bg-chip-bg px-2 py-px text-caption font-bold text-accent-2-text" data-testid="reaction-original-label">
              Original
            </span>
          )}
          <span className="font-semibold text-ink-900">{original.author.displayName}</span> · <When iso={original.createdAt} />
        </p>
        {original.body !== '' && <p className="mt-1 line-clamp-3 whitespace-pre-wrap break-words text-body text-sp-ink">{original.body}</p>}
      </div>
      {media && (
        <span className="relative block size-16 shrink-0 overflow-hidden rounded-xl bg-ink-100" aria-hidden="true">
          {original.media?.kind === 'photo' ? <PhotoThumb post={thumbPost} /> : <VideoThumb post={thumbPost} />}
        </span>
      )}
    </div>
  )
  return linked ? (
    <Link to={`/app/post/${original.id}`} className={clsx(box, 'hover:bg-ink-50')} data-testid="reaction-original" data-framed={framed || undefined}>
      {/* WCAG 2.5.3 Label in Name: the link is named by what it shows (author, time, text), with "Original post" read
          first; an aria-label would hide the visible words from speech and voice control. */}
      <span className="sr-only">Original post: </span>
      {inner}
    </Link>
  ) : (
    <div className={box.replace('block ', '')} data-testid="reaction-original" data-framed={framed || undefined}>
      {inner}
    </div>
  )
}

/**
 * SP-PRODUCT-004 3.1 (take_v2): the original at the top of the take screen, full width and playable, credited to its
 * creator. Shown by reference, never copied; its video plays without counting towards a qualified completion.
 */
export function TakeOriginalHero({ original }: { original: ReactionOriginal }) {
  const post = { id: original.id, media: original.media, author: original.author, body: original.body } as Post
  const kind = original.media?.kind
  return (
    <section
      className="overflow-hidden rounded-media border border-card-edge bg-paper"
      aria-label={`Original post by ${original.author.displayName}`}
      data-testid="take-original-hero"
    >
      {kind === 'photo' && <PostPhoto post={post} bleed />}
      {kind === 'video' && <PostVideo post={post} bleed counted={false} />}
      <div className="px-3.5 py-3">
        <p className="truncate text-meta text-sp-muted">
          Original by <span className="font-semibold text-ink-900">{original.author.displayName}</span> · <When iso={original.createdAt} />
        </p>
        {original.body !== '' && (
          <p className={`mt-1 whitespace-pre-wrap break-words text-sp-ink ${kind ? 'line-clamp-3 text-body' : 'line-clamp-6 text-subhead'}`}>{original.body}</p>
        )}
      </div>
    </section>
  )
}

/**
 * Under a post: for a take, the original it reacts to and who made it; for any post, how many takes it has.
 * `headerShown`: the card already shows the reaction's identity line at its top (reaction_identity), so it isn't
 * repeated here.
 */
export function PostReactionLines({ post, headerShown = false }: { post: Post; headerShown?: boolean }) {
  const info = usePostReaction(post.id)
  // SP-PRODUCT-004 3.3: a take with pieces plays as one video, with the original inside it.
  const pieces = useTakePieces(post.id, Boolean(info?.reaction))
  // SP-PRODUCT-004B (take_v2): a reaction recorded on the new screen plays with the original in sync in its corner.
  const takeV2 = useFeaturesState()?.takeV2 === true
  const recorded = takeV2 && pieces !== null && isRecordedReaction(pieces)
  // A written reaction shown at a moment of a video plays in the same synced player (the original, the words over it).
  const written = takeV2 && pieces !== null && isWrittenAtMoment(pieces) && (info?.reaction?.original == null || info.reaction.original.media?.kind === 'video')
  // SP-PRODUCT-005B (reaction_identity): "[mark] Rosa reacted to Grace" and a "Reaction" label replace the attribution
  // line; 005B2: the original (or the synced player) sits in the signature frame, the same for every kind of reaction.
  const identity = useReactionIdentityOn()
  if (!info) return null
  const r = info.reaction
  const frame = (node: ReactNode) => (identity ? <ReactionSignatureFrame>{node}</ReactionSignatureFrame> : node)
  const creditName = r ? (r.originalCreator?.displayName ?? r.original?.author.displayName ?? 'its creator') : ''
  return (
    <>
      {r && (
        <div className="mt-2.5 grid gap-1.5" data-testid="reaction-embed" data-state={r.state}>
          {identity && !headerShown && <ReactionHeaderLine post={post} reaction={r} />}
          {/* SP-PRODUCT-003 Package D: a shared comment, quoted above the post it was written on. */}
          <TakeCommentLine postId={post.id} />
          {!identity && r.originalCreator && (
            <p className="flex flex-wrap items-center gap-1 text-meta text-sp-muted" data-testid="reaction-attribution">
              <MessageSquareQuote className="size-4" aria-hidden="true" /> A reaction to a post by <MemberLink member={r.originalCreator} />
            </p>
          )}
          {frame(
            recorded && pieces ? (
              <RecordedReaction takeId={post.id} original={r.original} pieces={pieces} creditName={creditName} reactorName={post.author.displayName} identity={identity} />
            ) : written && pieces ? (
              <WrittenReaction
                original={r.original}
                text={pieces[0].text ?? ''}
                atMs={pieces[0].atMs ?? 0}
                creditName={creditName}
                reactorName={post.author.displayName}
                identity={identity}
              />
            ) : pieces && pieces.length > 0 ? (
              <SequencedTake takeId={post.id} original={r.original} pieces={pieces} creditName={creditName} framed={identity} />
            ) : r.original ? (
              <OriginalCard original={r.original} framed={identity} />
            ) : (
              <p
                className={clsx('px-3.5 py-3 text-meta text-sp-muted', identity ? 'rounded-xl' : 'rounded-media border border-dashed border-card-edge')}
                data-testid="reaction-original-gone"
              >
                {r.state === 'removed' ? 'The original post is no longer available.' : "The original post isn't available."}
              </p>
            ),
          )}
        </div>
      )}
      {info.takes > 0 && (
        <p className="mt-2 text-meta">
          <Link to={takesPath(post.id)} className="font-semibold text-brand-700 hover:underline" data-testid="post-takes-link">
            {info.takes === 1 ? '1 reaction' : `${info.takes} reactions`}
          </Link>
        </p>
      )}
    </>
  )
}

/** Create with ?take=<post id>: the original above the composer, while adding takes is on and allowed. */
export function useTakeOriginal(): { id: string | null; original: ReactionOriginal | null; refusal: string | null; loading: boolean } {
  const api = useAppApi()
  const on = useReactionsOn()
  const [params] = useSearchParams()
  const id = on ? params.get('take') : null
  const [state, setState] = useState<{ original: ReactionOriginal | null; refusal: string | null; loading: boolean }>({ original: null, refusal: null, loading: false })
  useEffect(() => {
    if (!id) return setState({ original: null, refusal: null, loading: false })
    let live = true
    setState({ original: null, refusal: null, loading: true })
    Promise.all([api.post(id), api.postReactions?.([id]) ?? Promise.resolve({} as Record<string, PostReactionInfo>)]).then(
      ([p, info]) => {
        if (!live) return
        if (!p) return setState({ original: null, refusal: "This post isn't available.", loading: false })
        const allowed = info[id]?.takeAllowed === true
        setState({
          original: { id: p.id, author: p.author, body: p.body, createdAt: p.createdAt, media: p.media ?? null },
          refusal: allowed ? null : p.isMine ? "You can't react to your own post." : "You can't react to this post.",
          loading: false,
        })
      },
      () => live && setState({ original: null, refusal: "This post isn't available right now.", loading: false }),
    )
    return () => {
      live = false
    }
  }, [api, id])
  return { id, ...state }
}

const SETTING_OPTIONS: Array<{ value: ReactionSetting; label: string }> = [
  { value: 'everyone', label: 'Everyone' },
  { value: 'followers', label: 'People who follow you' },
  { value: 'nobody', label: 'Nobody' },
]

/** Settings, privacy: who may add their take on the member's posts (shown while adding takes is on). */
export function ReactionSettingPanel() {
  const api = useAppApi()
  const on = useReactionsOn()
  const toast = useToast()
  const [value, setValue] = useState<ReactionSetting | null | undefined>(undefined)
  const [error, setError] = useState<unknown>(null)
  useEffect(() => {
    if (!on || !api.reactionSetting) return
    let live = true
    api.reactionSetting().then(
      (v) => live && setValue(v),
      (e) => live && setError(e),
    )
    return () => {
      live = false
    }
  }, [api, on])
  if (!on || value === null || !api.setReactionSetting) return null
  async function choose(next: ReactionSetting) {
    const before = value
    setValue(next)
    setError(null)
    try {
      await api.setReactionSetting!(next)
      toast({ tone: 'success', title: 'Saved' })
    } catch (e) {
      setValue(before)
      setError(e)
    }
  }
  return (
    <section className="mb-6 grid gap-2" aria-labelledby="reaction-setting-title" data-testid="reaction-setting">
      <h2 id="reaction-setting-title" className="font-display text-subhead font-extrabold text-ink-900">
        Reactions to your posts
      </h2>
      <p className="text-meta text-ink-700">Who can share your posts with their own reaction added. Reactions already shared stay, and you're always credited as the original creator.</p>
      <div role="radiogroup" aria-labelledby="reaction-setting-title" className="grid gap-1.5">
        {SETTING_OPTIONS.map((o) => (
          <label key={o.value} className="flex min-h-11 cursor-pointer items-center gap-3 rounded-2xl border border-ink-200 px-4 text-body" data-testid={`reaction-setting-${o.value}`}>
            <input type="radio" name="reaction-setting" value={o.value} checked={value === o.value} disabled={value === undefined} onChange={() => void choose(o.value)} className="h-4 w-4 accent-brand-600" />
            {o.label}
          </label>
        ))}
      </div>
      {error !== null && <p className="text-meta text-danger" role="alert">{messageFor(error)}</p>}
    </section>
  )
}
