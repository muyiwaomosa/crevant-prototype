import { useEffect, useState } from 'react'
import { Link, Navigate, useParams, useSearchParams } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import { useAuth } from '../auth/AuthProvider'
import { getSupabase } from '../auth/client'
import { relativeTime } from '../lib/time'
import { LinkedText } from '../lib/linkify'
import { SplitpostLogo } from '../logo/SplitpostLogo'
import { registrationOpenHere } from './auth/RegisterPage'
import { REGISTRATION_CODE, rememberRegistrationCode } from '../app/registration'

/**
 * One shared post, for someone without an account (docs/SHARED-POSTS.md): the whole photo or video, the caption, and the
 * creator's name, with a way to join (through the sharer's referral link, kept for attribution) or sign in. Never counts,
 * comments or anything about another member, and looking or watching here counts for nothing.
 *
 * It reads post-media/public-post (20270206000000). Where that is not there yet, or doesn't answer, it reads
 * app_public_post (20261204000000), which has the words but not the picture.
 */

type Media = { kind: 'photo' | 'video'; src: string; small: string | null; ratio: number | null; description: string | null }
export type SharedPost = {
  id: string
  body: string
  createdAt: string
  edited: boolean
  /** Its photo or video; 'members' when it has one this page couldn't get. */
  media: Media | 'members' | null
  topicLabel: string | null
  username: string
  displayName: string
}
type State = { kind: 'loading' } | { kind: 'ok'; post: SharedPost } | { kind: 'gone' } | { kind: 'busy' }

/** Where a new member is offered to follow the creator they came for. */
export const JOIN_FOR_KEY = 'splitpost.join_for'
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const REF = /^[0-9a-f]{16}$/

/** Only signed links into the two private media buckets, made absolute against the project's address. */
function mediaOf(v: unknown, base: string): SharedPost['media'] {
  if (!v || typeof v !== 'object') return null
  const m = v as Record<string, unknown>
  const kind = m.kind === 'video' ? 'video' : 'photo'
  const link = (x: unknown) => (typeof x === 'string' && x.startsWith(`/object/sign/post-${kind}s/`) ? `${base}${x}` : null)
  const src = link(m.src)
  if (!src) return 'members'
  const ratio = typeof m.width === 'number' && typeof m.height === 'number' && m.width > 0 && m.height > 0 ? m.width / m.height : null
  return { kind, src, small: link(m.small), ratio, description: typeof m.description === 'string' ? m.description : null }
}

export async function readSharedPost(client: SupabaseClient, base: string, id: string, ref: string | null): Promise<State> {
  const { data, error } = await client.functions.invoke('post-media/public-post', { body: { id, ref } })
  if (!error && data && typeof data === 'object' && typeof data.username === 'string') {
    return {
      kind: 'ok',
      post: {
        id, body: String(data.body ?? ''), createdAt: String(data.createdAt), edited: data.edited === true, media: mediaOf(data.media, base),
        topicLabel: typeof data.topic === 'string' ? data.topic : null, username: data.username, displayName: String(data.displayName),
      },
    }
  }
  const answer = (error as { context?: unknown } | null)?.context
  if (answer instanceof Response && answer.status === 404) return { kind: 'gone' }
  if (answer instanceof Response && answer.status === 429) return { kind: 'busy' }
  const older = await client.rpc('app_public_post', { p_post: id, p_ref: ref })
  if (older.error) return /rate_limited/.test(older.error.message ?? '') ? { kind: 'busy' } : { kind: 'gone' }
  const r = (Array.isArray(older.data) ? older.data[0] : null) as Record<string, unknown> | null
  if (!r) return { kind: 'gone' }
  return {
    kind: 'ok',
    post: {
      id: String(r.id), body: String(r.body), createdAt: String(r.created_at), edited: Boolean(r.edited), media: r.has_photo ? 'members' : null,
      topicLabel: (r.topic_label as string | null) ?? null, username: String(r.author_username), displayName: String(r.author_display_name),
    },
  }
}

export function PublicPostPage() {
  const { id = '' } = useParams()
  const [params] = useSearchParams()
  const ref = REF.test(params.get('r') ?? '') ? (params.get('r') as string) : null
  // A member's verified share (SP-GAM-003): the post's own page tells the server the shared link was opened.
  const shareToken = UUID.test(params.get('s') ?? '') ? (params.get('s') as string) : null
  // Members see it in the app; signing in or joining from here lands there too (with the share token, so the open still counts).
  const memberPath = UUID.test(id) ? `/app/post/${id}${shareToken ? `?s=${shareToken}` : ''}` : undefined
  const { status } = useAuth()
  const [state, setState] = useState<State>({ kind: 'loading' })

  // A referral link is kept on this device (first link wins, as on /register),
  // so attribution survives until joining opens (BL-008).
  useEffect(() => {
    if (ref && REGISTRATION_CODE.test(ref)) rememberRegistrationCode(ref)
  }, [ref])

  useEffect(() => {
    // A member goes to the app: their look is not a visit here.
    if (status === 'loading' || status === 'signed-in') return
    let live = true
    const client = getSupabase()
    if (!client || !UUID.test(id)) {
      setState({ kind: 'gone' })
      return
    }
    readSharedPost(client, `${(import.meta.env.VITE_SUPABASE_URL ?? '').replace(/\/+$/, '')}/storage/v1`, id, ref).then(
      (next) => {
        if (!live) return
        if (next.kind === 'ok') {
          try {
            window.localStorage.setItem(JOIN_FOR_KEY, JSON.stringify({ username: next.post.username, displayName: next.post.displayName, at: Date.now() }))
          } catch {
            // Storage may be unavailable: the follow prompt after joining is a nicety.
          }
        }
        setState(next)
      },
      () => live && setState({ kind: 'gone' }),
    )
    return () => {
      live = false
    }
  }, [id, ref, status])

  if (memberPath && status === 'signed-in') return <Navigate to={memberPath} replace />
  return <SharedPostView state={state} ref_={ref} memberPath={memberPath} />
}

export function SharedPostView({ state, ref_, memberPath, registrationOpen }: { state: State; ref_: string | null; memberPath?: string; registrationOpen?: boolean }) {
  return (
    <div className="min-h-screen bg-paper">
      <header className="border-b border-ink-100 bg-white">
        <div className="mx-auto flex h-14 max-w-xl items-center gap-2 px-4">
          <a href="https://www.splitpost.ca/" className="inline-flex min-h-11 items-center gap-2 font-display text-lg font-extrabold text-ink-900">
            <SplitpostLogo className="size-8" />
            Splitpost
          </a>
        </div>
      </header>
      <main className="mx-auto max-w-xl sm:px-4 sm:py-6">
        {state.kind === 'loading' && <p className="p-4 text-ink-600">Loading the post…</p>}
        {state.kind === 'busy' && <p className="p-4 text-ink-700">Lots of people are looking right now. Please try again in a minute.</p>}
        {state.kind === 'gone' && (
          <div className="bg-white p-5">
            <h1 className="font-display text-xl font-extrabold text-ink-900">This post isn't available</h1>
            <p className="mt-2 text-ink-700">It may have been removed, or its creator keeps their posts for members only.</p>
            <JoinActions ref_={ref_} next={memberPath} joinTo={memberPath} registrationOpen={registrationOpen} />
          </div>
        )}
        {state.kind === 'ok' && <Shared post={state.post} ref_={ref_} memberPath={memberPath} registrationOpen={registrationOpen} />}
      </main>
    </div>
  )
}

function Shared({ post, ref_, memberPath, registrationOpen }: { post: SharedPost; ref_: string | null; memberPath?: string; registrationOpen?: boolean }) {
  const first = post.displayName.split(/\s+/)[0] || post.displayName
  return (
    <>
      <article className="bg-white" data-testid="public-post">
        <header className="px-4 py-3">
          <h1 className="font-display text-base font-extrabold text-ink-900">{post.displayName}</h1>
          <p className="text-meta text-ink-600">
            @{post.username} · <time dateTime={post.createdAt}>{relativeTime(Date.parse(post.createdAt), Date.now())}</time>
            {post.topicLabel && <> · {post.topicLabel}</>}
            {post.edited && <> · Edited</>}
          </p>
        </header>
        {post.media !== null && post.media !== 'members' && <SharedMedia media={post.media} name={post.displayName} />}
        {post.media === 'members' && (
          <p className="mx-4 bg-ink-100/70 px-4 py-3 text-meta text-ink-700">This post includes a photo or video. Members can see it on Splitpost.</p>
        )}
        {post.body.trim() !== '' && (
          <p className="whitespace-pre-wrap break-words px-4 pt-3 text-body leading-relaxed text-ink-900">
            <LinkedText text={post.body} />
          </p>
        )}
        <div className="h-4" />
      </article>
      {/* Stays in sight under a tall photo or video, then rests below the post. */}
      <section aria-labelledby="join-from-post" className="sticky bottom-0 border-t border-ink-100 bg-white px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3" data-testid="public-post-join">
        <h2 id="join-from-post" className="font-display text-base font-bold text-ink-900">See what {first} posts next</h2>
        <p className="mt-0.5 text-meta text-ink-700">Join Splitpost to react, comment and follow.</p>
        <JoinActions ref_={ref_} username={post.username} next={memberPath} joinTo={memberPath} registrationOpen={registrationOpen} />
      </section>
    </>
  )
}

/** The whole picture, never cropped; its space is kept while it loads. */
function SharedMedia({ media, name }: { media: Media; name: string }) {
  const [failed, setFailed] = useState(false)
  if (failed) {
    return <p role="status" className="mx-4 bg-ink-100/70 px-4 py-3 text-meta text-ink-700">The {media.kind} didn't load. Refresh the page to try again.</p>
  }
  const style = media.ratio ? { aspectRatio: String(media.ratio) } : undefined
  const box = 'mx-auto block max-h-[70vh] w-full bg-ink-100 object-contain'
  return media.kind === 'photo' ? (
    <img src={media.src} alt={media.description ?? `Photo by ${name}`} style={style} className={box} onError={() => setFailed(true)} data-testid="public-post-photo" />
  ) : (
    <video src={media.src} poster={media.small ?? undefined} controls playsInline preload="metadata" aria-label={media.description ?? `Video by ${name}`} style={style} className={box}
      onError={() => setFailed(true)} data-testid="public-post-video" />
  )
}

/**
 * What a visitor can do next (BL-008), honest about where Splitpost is: while
 * registration is closed, nothing pretends to work. The visitor is told so,
 * their invitation is kept on this device, and they can sign in, read about
 * Splitpost or open the waitlist page (which says whether it is open).
 */
export function JoinActions({
  ref_,
  username,
  next: given,
  joinTo,
  registrationOpen = registrationOpenHere(),
}: {
  ref_: string | null
  username?: string
  /** Where signing in leads instead of the profile (a shared post). */
  next?: string
  /** Where a new member lands after confirming and first run (the shared post); kept by the register page. */
  joinTo?: string
  registrationOpen?: boolean
}) {
  const next = given ?? (username ? `/app/u/${username}` : '/app')
  const follow = username && !given
  const signIn = (
    <Link
      to={`/sign-in?next=${encodeURIComponent(next)}`}
      className="inline-flex h-11 shrink-0 items-center rounded-full border border-ink-200 bg-white px-5 text-sm font-semibold text-ink-800 hover:bg-ink-50"
    >
      Sign in{follow ? ' and follow' : ''}
    </Link>
  )
  if (!registrationOpen) {
    return (
      <div className="mt-4 space-y-3" data-testid="join-closed">
        <p className="text-[14px] text-ink-700">
          Splitpost isn't open to new members yet. {ref_ ? 'Your invitation is saved on this device, so this link will still work when joining opens.' : 'You can read about it and see when the waitlist opens.'}
        </p>
        <div className="flex flex-wrap gap-2">
          {signIn}
          <a href="https://www.splitpost.ca/" className="inline-flex h-11 items-center rounded-full bg-brand-600 px-5 text-sm font-semibold text-white hover:bg-brand-700">
            About Splitpost
          </a>
          <a href="https://www.splitpost.ca/join" className="inline-flex h-11 items-center rounded-full border border-ink-200 bg-white px-5 text-sm font-semibold text-ink-800 hover:bg-ink-50">
            The waitlist
          </a>
        </div>
      </div>
    )
  }
  return (
    <div className="mt-3 flex gap-2">
      {ref_ ? (
        <Link to={`/register/${ref_}${joinTo ? `?next=${encodeURIComponent(joinTo)}` : ''}`} className="inline-flex h-11 flex-1 items-center justify-center rounded-full bg-brand-600 px-5 text-sm font-semibold text-white hover:bg-brand-700">
          Join Splitpost
        </Link>
      ) : (
        <a href="https://www.splitpost.ca/join" className="inline-flex h-11 flex-1 items-center justify-center rounded-full bg-brand-600 px-5 text-sm font-semibold text-white hover:bg-brand-700">
          Join the waitlist
        </a>
      )}
      {signIn}
    </div>
  )
}
