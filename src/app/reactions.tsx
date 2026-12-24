import { useEffect, useState } from 'react'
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

/**
 * SP-PRODUCT-003 v3.1 Package C: reactions ("Add your take"). A take is the member's own post with the post it reacts
 * to embedded by reference: nothing of the original is copied, and it shows only while the original is live and
 * visible. Adding a take needs the switch (reactions); takes already made always show their original, or say it is
 * gone, whatever the switch says. Reactions earn nothing in the live economy.
 */

/** Adding takes is on (the switch, as the app reads it). */
export function useReactionsOn(): boolean {
  return useFeaturesState()?.reactions === true
}
/** The server knows reactions (the migration is applied), so cards may ask about takes; otherwise nothing is read. */
export function useReactionsKnown(): boolean {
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
  // no longer hides Add your take until the screen is reopened.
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
export function usePostReaction(postId: string): PostReactionInfo | null {
  const api = useAppApi()
  const enabled = useReactionsKnown()
  const store = reactionStore(api)
  const [, bump] = useState(0)
  useEffect(() => (enabled ? store.subscribe(() => bump((v) => v + 1)) : undefined), [store, enabled])
  useEffect(() => {
    if (enabled) store.request(postId)
  }, [store, postId, enabled])
  return enabled ? (store.info.get(postId)?.value ?? null) : null
}

const PRELOAD_MS = 600
/**
 * SP-PRODUCT-004 design v6: Home folds several Clique takes on one post into a rail, so it reads what each post reacts
 * to before it shows the list and nothing moves afterwards. Never holds Home up for more than a moment: without an
 * answer by then, every take shows as its own card.
 */
export async function preloadReactions(api: ReturnType<typeof useAppApi>, ids: string[]): Promise<void> {
  const store = reactionStore(api)
  for (const id of ids) store.request(id)
  const ready = () => ids.every((id) => store.info.has(id))
  if (!api.postReactions || ready()) return
  await new Promise<void>((resolve) => {
    const finish = () => {
      stop()
      clearTimeout(timer)
      resolve()
    }
    const stop = store.subscribe(() => ready() && finish())
    const timer = setTimeout(finish, PRELOAD_MS)
  })
}
/** What is already known about a post's reaction, without asking again. */
export const knownReaction = (api: ReturnType<typeof useAppApi>, id: string): PostReactionInfo | null | undefined => reactionStore(api).info.get(id)?.value

/** After a take is published, the original's count and "may add a take" are read again. */
export function useForgetReaction(): (postId: string) => void {
  const api = useAppApi()
  return (postId) => reactionStore(api).forget(postId)
}

export const takePath = (postId: string) => `/app/new?take=${encodeURIComponent(postId)}`
export const takesPath = (postId: string) => `/app/post/${encodeURIComponent(postId)}/takes`

/** The original, embedded in a take or above the composer. Opens the original's own page. */
export function OriginalCard({ original, linked = true }: { original: ReactionOriginal; linked?: boolean }) {
  const thumbPost = { id: original.id, media: original.media } as Post
  const media = original.media?.kind === 'photo' || original.media?.kind === 'video'
  const inner = (
    <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-3">
      <div className="min-w-0">
        <p className="truncate text-meta text-sp-muted">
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
    <Link
      to={`/app/post/${original.id}`}
      className="block rounded-media border border-card-edge bg-paper px-3.5 py-3 hover:bg-ink-50"
      aria-label={`Original post by ${original.author.displayName}`}
      data-testid="reaction-original"
    >
      {inner}
    </Link>
  ) : (
    <div className="rounded-media border border-card-edge bg-paper px-3.5 py-3" data-testid="reaction-original">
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

/** Under a post: for a take, the original it reacts to and who made it; for any post, how many takes it has. */
export function PostReactionLines({ post, look = 'card' }: { post: Post; look?: 'card' | 'v2' }) {
  const info = usePostReaction(post.id)
  // SP-PRODUCT-004 3.3: a take with pieces plays as one video, with the original inside it.
  const pieces = useTakePieces(post.id, Boolean(info?.reaction))
  if (!info) return null
  const r = info.reaction
  // Design v6: a photo take carries its original on the picture (ReactionInset); any other take names it in one row.
  const v2Original = look === 'v2' && !!r?.original && !(pieces && pieces.length > 0)
  const compact = v2Original && !(post.media?.kind === 'photo' && r?.original?.media)
  return (
    <>
      {r && (
        <div className="mt-2.5 grid grid-cols-[minmax(0,1fr)] gap-1.5 empty:hidden" data-testid="reaction-embed" data-state={r.state}>
          {/* SP-PRODUCT-003 Package D: a shared comment, quoted above the post it was written on. */}
          <TakeCommentLine postId={post.id} />
          {r.originalCreator && !v2Original && (
            <p className="flex flex-wrap items-center gap-1 text-meta text-sp-muted" data-testid="reaction-attribution">
              <MessageSquareQuote className="size-4" aria-hidden="true" /> A take on a post by <MemberLink member={r.originalCreator} />
            </p>
          )}
          {pieces && pieces.length > 0 ? (
            <SequencedTake takeId={post.id} original={r.original} pieces={pieces} creditName={r.originalCreator?.displayName ?? r.original?.author.displayName ?? 'its creator'} />
          ) : r.original && look === 'v2' ? (
            compact && <ReactingTo original={r.original} />
          ) : r.original ? (
            <OriginalCard original={r.original} />
          ) : (
            <p className="rounded-media border border-dashed border-card-edge px-3.5 py-3 text-meta text-sp-muted" data-testid="reaction-original-gone">
              {r.state === 'removed' ? 'The original post is no longer available.' : "The original post isn't available."}
            </p>
          )}
        </div>
      )}
      {info.takes > 0 && look === 'card' && (
        <p className="mt-2 text-meta">
          <Link to={takesPath(post.id)} className="font-semibold text-brand-700 hover:underline" data-testid="post-takes-link">
            {info.takes === 1 ? '1 take' : `${info.takes} takes`}
          </Link>
        </p>
      )}
    </>
  )
}

/** Design v6: "Reacting to Amara's photo", with the original's picture; opens the original. */
function ReactingTo({ original }: { original: ReactionOriginal }) {
  const thumb = { id: original.id, media: original.media } as Post
  return (
    <Link
      to={`/app/post/${original.id}`}
      className="flex min-h-14 items-center gap-3 rounded-[18px] bg-paper p-2 pr-3.5 text-left transition-colors hover:bg-ink-100"
      data-testid="reaction-original"
    >
      {original.media && (
        <span aria-hidden="true" className="relative block size-11 shrink-0 overflow-hidden rounded-[12px] bg-ink-100 [&_[data-testid=video-thumb-badge]]:hidden">
          {original.media.kind === 'video' ? <VideoThumb post={thumb} /> : <PhotoThumb post={thumb} />}
        </span>
      )}
      <span className={original.media ? 'min-w-0' : 'min-w-0 pl-1.5'}>
        <span className="block truncate text-meta font-semibold text-ink-900" data-testid="reaction-attribution">
          Reacting to {original.author.displayName}'s {original.media?.kind ?? 'post'}
        </span>
        {original.body !== '' && <span className="block truncate text-meta text-sp-muted">{original.body}</span>}
      </span>
    </Link>
  )
}

/** Design v6: on a photo take, the picture or video it reacts to, set into the corner and named. */
export function ReactionInset({ post }: { post: Post }) {
  const r = usePostReaction(post.id)?.reaction
  const pieces = useTakePieces(post.id, Boolean(r))
  if (!r?.original?.media || (pieces && pieces.length > 0)) return null
  const thumb = { id: r.original.id, media: r.original.media } as Post
  const name = r.original.author.displayName
  return (
    <Link
      to={`/app/post/${r.original.id}`}
      className="absolute right-3.5 top-3.5 block h-[108px] w-[84px] overflow-hidden rounded-[18px] bg-ink-800 ring-2 ring-white focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white [&_[data-testid=video-thumb-badge]]:hidden"
      data-testid="reaction-original"
    >
      {r.original.media.kind === 'video' ? <VideoThumb post={thumb} /> : <PhotoThumb post={thumb} />}
      <span aria-hidden="true" className="absolute inset-x-0 bottom-0 truncate bg-linear-to-t from-black/80 to-black/0 px-2 pb-1.5 pt-5 text-caption font-semibold text-white">
        {name.split(/\s+/)[0]}
      </span>
      <span className="sr-only">{`A take on ${name}'s ${r.original.media.kind}`}</span>
    </Link>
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
          refusal: allowed ? null : p.isMine ? "You can't add a take on your own post." : "You can't add your take on this post.",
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
        Takes on your posts
      </h2>
      <p className="text-meta text-ink-700">Who can share your posts with their own take added. Takes already shared stay, and you're always credited as the original creator.</p>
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
