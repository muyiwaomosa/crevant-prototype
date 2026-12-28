import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { Link, useParams } from 'react-router-dom'
import { Check, ChevronRight, X } from 'lucide-react'
import type { Member, Post } from '../api'
import { useAppApi } from '../AppApiContext'
import { ErrorNote, PostItem, RelationshipButtons, useLoad } from '../components'
import { CatchUpPage } from '../pages'
import { useDesignV3On } from '../designV2'
import { BackButton, useBack } from '../navigation'
import { PictureAvatar } from '../avatars'
import { cliqueSinceLabel, useCliqueAddedAt } from '../cliqueSince'
import { usePublicCreatorInfo } from '../profileIdentity'
import { V8Pill } from '../v8Primitives'
import { HomeCardsProvider } from './homeShared'
import { personStyle } from './person'
import './catch-up.css'

/**
 * The screen a Clique member's picture opens (/app/catch-up/:username, "Their new posts"; design_v3), as a story
 * (founder approved, Dec 28, 2026): a line for each new post at the top, who it is and "1 of 2 new posts", the post,
 * then Reply, Like and React along the bottom. With design_v3 off the route renders today's CatchUpPage unchanged.
 *
 * The same reads and rules as CatchUpPage: the member (app_member), their unseen posts newest 20 shown oldest first
 * (app_catch_up, "Show earlier unseen posts" for the 20 before), then, once every unseen post is shown and you follow
 * them, their earlier posts (the profile's own read) without repeats. One post shows at a time and nothing moves on by
 * itself: Next post, a swipe, the lines at the top or the arrow keys. Each is the app's own post card, so a post is
 * marked as seen exactly as before (half of it on screen for two seconds), and only the ones opened.
 *
 * After the last (or with nothing new): their card (picture, name, how you are connected, the profile's own Follow and
 * Clique buttons) and their earlier posts.
 */
export function CatchUpRoute() {
  return useDesignV3On() ? <V8CatchUpPage /> : <CatchUpPage />
}

/** How you are connected to them, in a few words (the relationship line on the header). */
export function relationshipLine(m: Pick<Member, 'isMe' | 'inMyClique' | 'followedByMe'>, since: string | null): string {
  if (m.isMe) return 'You'
  if (m.inMyClique) return since ? `In your Clique · ${since.replace(/^In your Clique /, '')}` : 'In your Clique'
  return m.followedByMe ? 'Following' : 'Not following yet'
}

/** "3 new posts", "20+ new posts" (a full page may have more before it), "All caught up". */
export function newPostsLabel(count: number, more: boolean): string {
  if (count === 0) return 'All caught up'
  return `${count}${more ? '+' : ''} new post${count === 1 && !more ? '' : 's'}`
}

export function V8CatchUpPage() {
  const api = useAppApi()
  const close = useBack('/app')
  const { username = '' } = useParams()
  const member = useLoad(() => api.member(username), [api, username])
  const m = member.data
  const id = m?.id ?? null
  const [posts, setPosts] = useState<Post[] | null>(null)
  const [error, setError] = useState<unknown>(null)
  const [hasEarlier, setHasEarlier] = useState(false)
  const [loadingEarlier, setLoadingEarlier] = useState(false)
  // After the unseen posts: the member's earlier posts (the same posts as on their profile).
  // The new post on screen (none chosen yet: the oldest), and whether the member went past the last one.
  const [at, setAt] = useState<string | null>(null)
  const [done, setDone] = useState(false)
  const swipe = useRef<{ x: number; y: number } | null>(null)
  const recent = useLoad(async () => (id ? api.memberPosts(id) : []), [api, id])

  useEffect(() => {
    if (!id) return
    let live = true
    setPosts(null)
    setAt(null)
    setDone(false)
    setError(null)
    api
      .catchUp(id)
      .then((p) => {
        if (!live) return
        setPosts(p)
        setHasEarlier(p.length === 20)
      })
      .catch((e) => live && setError(e))
    return () => {
      live = false
    }
  }, [api, id])

  async function showEarlier() {
    if (!id || !posts || posts.length === 0 || loadingEarlier) return
    setLoadingEarlier(true)
    setError(null)
    try {
      const oldest = posts[0]
      const earlier = await api.catchUp(id, { createdAt: oldest.createdAt, id: oldest.id })
      const known = new Set(posts.map((p) => p.id))
      const fresh = earlier.filter((p) => !known.has(p.id))
      setPosts([...fresh, ...posts])
      // On to the oldest of them, so the story still runs in order.
      if (fresh[0]) {
        setAt(fresh[0].id)
        setDone(false)
      }
      setHasEarlier(earlier.length === 20)
    } catch (e) {
      setError(e)
    } finally {
      setLoadingEarlier(false)
    }
  }

  const index = Math.max(0, posts?.findIndex((p) => p.id === at) ?? 0)
  const go = (n: number) => {
    if (!posts || n < 0) return
    if (n >= posts.length) setDone(true)
    else setAt(posts[n].id)
    window.scrollTo?.({ top: 0 })
  }
  const inStory = !!posts && posts.length > 0 && !done

  if (member.loading && member.data === undefined)
    return (
      <section className="v8s" data-v8-push="" data-testid="v8-catch-up-loading" aria-busy="true" aria-label="Loading">
        <div className="v8s-skel v8-skel" />
      </section>
    )
  if (member.error !== null) return <ErrorNote error={member.error} />
  if (!m)
    return (
      <section className="v8s" data-v8-push="">
        <div className="v8s-bar">
          <BackButton parent="/app" />
        </div>
        <div className="v8s-empty">
          <b>This member isn’t available</b>
        </div>
      </section>
    )
  const follows = m.followedByMe || m.isMe
  const first = m.displayName.trim().split(/\s+/)[0] || m.displayName

  if (inStory) {
    const post = posts[index]
    const last = index === posts.length - 1
    return (
      <section
        className="v8s"
        data-v8-push=""
        data-v8="catch-up"
        data-story=""
        data-testid="v8-catch-up"
        aria-labelledby="v8s-name"
        style={{ ...personStyle(m.id), '--v8s-reply': `"Reply to ${first.replace(/["\\]/g, '')}"` } as CSSProperties}
        onKeyDown={(e) => {
          if (e.target instanceof HTMLElement && e.target.closest('input, textarea, video, [role="slider"], [role="dialog"], [role="menu"]')) return
          if (e.key === 'ArrowRight') go(index + 1)
          if (e.key === 'ArrowLeft') go(index - 1)
        }}
        onTouchStart={(e) => (swipe.current = e.touches.length === 1 ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null)}
        onTouchEnd={(e) => {
          const from = swipe.current
          swipe.current = null
          const t = e.changedTouches[0]
          if (!from || !t) return
          const dx = t.clientX - from.x
          if (Math.abs(dx) > 60 && Math.abs(dx) > 2 * Math.abs(t.clientY - from.y)) go(index + (dx < 0 ? 1 : -1))
        }}
      >
        <div className="v8s-lines" data-testid="v8-catch-up-lines">
          {posts.map((p, i) => (
            <button key={p.id} type="button" onClick={() => go(i)} aria-label={`New post ${i + 1} of ${posts.length}`} aria-current={i === index ? 'step' : undefined} data-on={i <= index ? '' : undefined} />
          ))}
        </div>
        <header className="v8s-head" data-testid="v8-catch-up-header">
          <Link to={`/app/u/${m.username}`} className="v8s-who" aria-label={`${m.displayName}'s profile`} data-testid="v8-catch-up-see-profile">
            <span className="v8s-ring" data-testid="v8-catch-up-picture">
              <PictureAvatar id={m.id} name={m.displayName} size={36} />
            </span>
            <span className="v8s-names">
              <h1 id="v8s-name">
                <span className="sr-only">Catching up with </span>
                {m.displayName}
              </h1>
              <small data-testid="v8-catch-up-count" aria-live="polite">
                {index + 1} of {newPostsLabel(posts.length, hasEarlier)}
              </small>
            </span>
          </Link>
          <button type="button" onClick={close} aria-label="Close" className="v8s-x" data-testid="nav-back">
            <X className="size-6" strokeWidth={2} aria-hidden="true" />
          </button>
        </header>
        {error !== null && <ErrorNote error={error} />}
        {hasEarlier && index === 0 && (
          <button type="button" onClick={showEarlier} disabled={loadingEarlier} className="v8s-link">
            {loadingEarlier ? 'Loading…' : 'Show earlier unseen posts'}
          </button>
        )}
        <HomeCardsProvider on>
          <div className="v8s-post" data-testid="v8-catch-up-new">
            <PostItem key={post.id} post={post} />
          </div>
        </HomeCardsProvider>
        <button type="button" onClick={() => go(index + 1)} className="v8s-link v8s-next" data-testid="v8-catch-up-next">
          {!last ? 'Next post' : hasEarlier ? 'Finish' : `See ${first}’s earlier posts`}
          <ChevronRight className="size-4" strokeWidth={2.4} aria-hidden="true" />
        </button>
      </section>
    )
  }

  // Every unseen post shown: the member's earlier posts, without repeating any.
  const earlier = posts && !hasEarlier && follows && recent.data ? recent.data.filter((p) => !posts.some((u) => u.id === p.id)) : null
  return (
    <section className="v8s" data-v8-push="" data-v8="catch-up" data-testid="v8-catch-up" aria-labelledby="v8s-name">
      <div className="v8s-bar">
        <BackButton parent="/app" />
        <span aria-hidden="true">{m.inMyClique ? 'Your Clique' : 'Catching up'}</span>
        <span className="w-11" aria-hidden="true" />
      </div>
      <CatchUpHeader member={m} count={posts && !hasEarlier ? 0 : null} onChange={(next) => member.setData((x) => (x ? { ...x, ...next } : x))} />
      {error !== null && <ErrorNote error={error} />}
      {posts === null && error === null && (
        <div role="status" aria-label="Loading unseen posts…">
          <span className="v8s-skel v8-skel" />
        </div>
      )}
      {posts && posts.length === 0 && !follows && (
        <div className="v8s-empty" data-testid="v8-catch-up-empty">
          <b>Not following yet</b>
          <span>Follow {m.displayName} to catch up on their new posts.</span>
        </div>
      )}
      {posts && posts.length === 0 && follows && (
        <p className="v8s-caught" data-testid="caught-up">
          <Check className="size-4 shrink-0" strokeWidth={2.6} aria-hidden="true" /> Nothing new from {m.displayName}. Here are their earlier posts.
        </p>
      )}
      {hasEarlier && (
        <button type="button" onClick={showEarlier} disabled={loadingEarlier} className="v8s-link" data-testid="v8-catch-up-more">
          {loadingEarlier ? 'Loading…' : 'Show earlier unseen posts'}
        </button>
      )}
      {posts && posts.length > 0 && (
        <button
          type="button"
          className="v8s-link"
          onClick={() => {
            setDone(false)
            setAt(posts[0].id)
          }}
          data-testid="v8-catch-up-again"
        >
          Watch the new posts again
        </button>
      )}
      {earlier && (
        <section aria-labelledby="earlier-title" className="v8s-sec" data-testid="v8-catch-up-earlier">
          <h2 id="earlier-title">Earlier from {m.displayName}</h2>
          {earlier.length === 0 ? (
            <p className="v8s-none">No earlier posts.</p>
          ) : (
            <HomeCardsProvider on>
              <ul>
                {earlier.map((p) => (
                  <li key={p.id}>
                    <PostItem post={p} />
                  </li>
                ))}
              </ul>
            </HomeCardsProvider>
          )}
        </section>
      )}
      {posts && (
        <div className="v8s-foot">
          <V8Pill to="/app" tone="primary">
            Back to Home
          </V8Pill>
          <V8Pill to={`/app/u/${m.username}`} tone="secondary" testId="v8-catch-up-see-profile">
            See profile
          </V8Pill>
        </div>
      )}
    </section>
  )
}

/** The member on their own soft colour: picture, name, handle and topic, how you are connected, Follow and Clique. */
function CatchUpHeader({ member: m, count, onChange }: { member: Member; count: number | null; onChange: (next: { followedByMe: boolean; inMyClique: boolean }) => void }) {
  const addedAt = useCliqueAddedAt(m.id, !m.isMe && m.inMyClique)
  const since = addedAt ? cliqueSinceLabel(addedAt) : null
  const topic = usePublicCreatorInfo(m.id).topics[0] ?? null
  return (
    <header className="v8s-card" style={personStyle(m.id)} data-testid="v8-catch-up-header">
      <div className="v8s-who">
        <span className="v8s-ring" data-big="" data-testid="v8-catch-up-picture">
          <PictureAvatar id={m.id} name={m.displayName} size={64} />
        </span>
        <span className="v8s-names">
          <h1 id="v8s-name">
            <span className="sr-only">Catching up with </span>
            {m.displayName}
          </h1>
          <small>
            @{m.username}
            {topic ? ` · ${topic}` : ''}
          </small>
          <small data-testid="v8-catch-up-relationship" data-clique={m.inMyClique ? 'true' : undefined}>
            {relationshipLine(m, since)}
          </small>
        </span>
      </div>
      {count === 0 && (
        <span className="v8s-count" data-testid="v8-catch-up-count" data-none="true">
          <Check className="size-4" strokeWidth={2.6} aria-hidden="true" />
          {newPostsLabel(0, false)}
        </span>
      )}
      {!m.isMe && (
        <div className="v8s-acts" data-testid="v8-catch-up-actions">
          <RelationshipButtons member={m} onChange={onChange} size="md" source="catch_up" variant="signature" />
        </div>
      )}
    </header>
  )
}
