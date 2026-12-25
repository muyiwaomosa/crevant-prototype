import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { Check, UserPlus, UserRound } from 'lucide-react'
import type { Member, Post } from '../api'
import { useAppApi } from '../AppApiContext'
import { ErrorNote, PostItem, RelationshipButtons, useLoad } from '../components'
import { CatchUpPage } from '../pages'
import { useDesignV3On } from '../designV2'
import { BackButton } from '../navigation'
import { PictureAvatar } from '../avatars'
import { cliqueSinceLabel, useCliqueAddedAt } from '../cliqueSince'
import { usePublicCreatorInfo } from '../profileIdentity'
import { paletteField } from '../v8Colour'
import { V8GlassButton, V8Pill, v8FieldStyle } from '../v8Primitives'
import { HomeCardsProvider } from './homeShared'
import { useV8Skin, v8IndexFor } from './profileCreateSkin'
import { FitTitle } from './fitTitle'
import './catch-up.css'

/**
 * v8.1 (design_v3 only): the screen a Clique member's picture opens (/app/catch-up/:username, "Their new posts", the
 * founder's choice for a Clique tap). With design_v3 off the route renders today's CatchUpPage unchanged.
 *
 * The same reads and rules as CatchUpPage: the member (app_member), their unseen posts newest 20 shown oldest first
 * (app_catch_up, "Show earlier unseen posts" for the 20 before), then, once every unseen post is shown and you follow
 * them, their earlier posts (the profile's own read) without repeats. Posts are the app's own post cards, so a post is
 * marked as seen exactly as before (the view tracker on each card: half of it on screen for two seconds).
 *
 * In the v8 look: a Back bar with a glass button to their profile; a colour block with their picture in a ring, their
 * name in Archivo capitals, "@handle · topic", how you are connected (In your Clique since ..., Following) and how many
 * new posts there are; Follow and Clique as on their profile (the same buttons, limits and eligibility) and See profile;
 * then the new posts as v8 colour cards, then the earlier ones.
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
  const { username = '' } = useParams()
  const member = useLoad(() => api.member(username), [api, username])
  const m = member.data
  const id = m?.id ?? null
  const [posts, setPosts] = useState<Post[] | null>(null)
  const [error, setError] = useState<unknown>(null)
  const [hasEarlier, setHasEarlier] = useState(false)
  const [loadingEarlier, setLoadingEarlier] = useState(false)
  // After the unseen posts: the member's earlier posts (the same posts as on their profile).
  const recent = useLoad(async () => (id ? api.memberPosts(id) : []), [api, id])

  useEffect(() => {
    if (!id) return
    let live = true
    setPosts(null)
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
      setPosts([...earlier.filter((p) => !known.has(p.id)), ...posts])
      setHasEarlier(earlier.length === 20)
    } catch (e) {
      setError(e)
    } finally {
      setLoadingEarlier(false)
    }
  }

  if (member.loading && member.data === undefined)
    return (
      <section className="v8c" data-v8-push="" data-testid="v8-catch-up-loading" aria-busy="true" aria-label="Loading">
        <div className="v8c-head v8-skel" />
      </section>
    )
  if (member.error !== null) return <ErrorNote error={member.error} />
  if (!m)
    return (
      <section className="v8c" data-v8-push="">
        <div className="v8c-bar">
          <BackButton parent="/app" className="v8c-back" />
        </div>
        <div className="v8c-empty">
          <b>This member isn’t available</b>
        </div>
      </section>
    )
  const follows = m.followedByMe || m.isMe
  const first = m.displayName.trim().split(/\s+/)[0] || m.displayName
  const earlier = posts && !hasEarlier && follows && recent.data ? recent.data.filter((p) => !posts.some((u) => u.id === p.id)) : null
  return (
    <section className="v8c" data-v8-push="" data-v8="catch-up" data-testid="v8-catch-up" aria-labelledby="v8c-name">
      <div className="v8c-bar">
        <BackButton parent="/app" className="v8c-back" />
        <span className="v8c-bar-title" aria-hidden="true">
          {m.inMyClique ? 'Your Clique' : 'Catching up'}
        </span>
        <V8GlassButton label={`See ${m.displayName}'s profile`} to={`/app/u/${m.username}`} icon={<UserRound className="size-5" strokeWidth={2.2} />} testId="v8-catch-up-profile-icon" />
      </div>
      <CatchUpHeader member={m} count={posts?.length ?? null} more={hasEarlier} onChange={(next) => member.setData((x) => (x ? { ...x, ...next } : x))} />
      {error !== null && <ErrorNote error={error} />}
      {posts === null && error === null && (
        <div className="v8c-list" role="status" aria-label="Loading unseen posts…">
          <span className="v8c-skel v8-skel" />
        </div>
      )}
      {posts && posts.length === 0 && !follows && (
        <div className="v8c-empty" data-testid="v8-catch-up-empty">
          <span className="v8c-empty-icon" aria-hidden="true">
            <UserPlus className="size-7" strokeWidth={2.2} />
          </span>
          <b>Not following yet</b>
          <span>Follow {m.displayName} to catch up on their new posts.</span>
          <V8Pill to={`/app/u/${m.username}`} tone="secondary">
            See {m.displayName}'s profile
          </V8Pill>
        </div>
      )}
      {posts && posts.length === 0 && follows && (
        <p className="v8c-caught" data-testid="caught-up">
          <Check className="size-4 shrink-0" strokeWidth={2.6} aria-hidden="true" /> Nothing new from {m.displayName}. Here are their earlier posts.
        </p>
      )}
      {posts && posts.length > 0 && (
        <section aria-labelledby="v8c-new" className="v8c-sec" data-testid="v8-catch-up-new">
          <div className="v8c-sh">
            <h2 id="v8c-new" className="v8c-sh-title">
              New from {first}
            </h2>
            <p className="v8c-sub">Oldest first. Marked as seen as you read them.</p>
          </div>
          {hasEarlier && (
            <div className="v8c-earlier">
              <button type="button" onClick={showEarlier} disabled={loadingEarlier} className="v8c-btn" data-tone="secondary">
                {loadingEarlier ? 'Loading…' : 'Show earlier unseen posts'}
              </button>
            </div>
          )}
          <HomeCardsProvider on>
            <ul className="v8c-list">
              {posts.map((p) => (
                <li key={p.id}>
                  <PostItem post={p} />
                </li>
              ))}
            </ul>
          </HomeCardsProvider>
        </section>
      )}
      {/* Once every unseen post is shown: the member's earlier posts, without repeating any. */}
      {earlier && (
        <section aria-labelledby="earlier-title" className="v8c-sec" data-testid="v8-catch-up-earlier">
          <div className="v8c-sh">
            <h2 id="earlier-title" className="v8c-sh-title">
              Earlier from {m.displayName}
            </h2>
          </div>
          {earlier.length === 0 ? (
            <p className="v8c-sub v8c-none">No earlier posts.</p>
          ) : (
            <HomeCardsProvider on>
              <ul className="v8c-list">
                {earlier.map((p) => (
                  <li key={p.id}>
                    <PostItem post={p} />
                  </li>
                ))}
              </ul>
            </HomeCardsProvider>
          )}
          <div className="v8c-foot">
            <V8Pill to="/app" tone="primary">
              Back to Home
            </V8Pill>
            <V8Pill to={`/app/u/${m.username}`} tone="secondary">
              See profile
            </V8Pill>
          </div>
        </section>
      )}
    </section>
  )
}

/** The member on a colour block: picture in a ring, name, handle and topic, how you are connected, the new count, actions. */
function CatchUpHeader({ member: m, count, more, onChange }: { member: Member; count: number | null; more: boolean; onChange: (next: { followedByMe: boolean; inMyClique: boolean }) => void }) {
  const skin = useV8Skin()
  const slot = v8IndexFor(m.id)
  const field = paletteField(slot, skin)
  const addedAt = useCliqueAddedAt(m.id, !m.isMe && m.inMyClique)
  const since = addedAt ? cliqueSinceLabel(addedAt) : null
  const topic = usePublicCreatorInfo(m.id).topics[0] ?? null
  return (
    <header className="v8c-head" style={v8FieldStyle(field)} data-testid="v8-catch-up-header">
      <div className="v8c-id">
        <span className="v8c-ring" data-testid="v8-catch-up-picture">
          <PictureAvatar id={m.id} name={m.displayName} size={84} />
        </span>
        <div className="v8c-who">
          <span className="v8c-rel" data-testid="v8-catch-up-relationship" data-clique={m.inMyClique ? 'true' : undefined}>
            {m.inMyClique && <span className="v8c-rel-dot" aria-hidden="true" />}
            {relationshipLine(m, since)}
          </span>
          <h1 id="v8c-name" className="v8c-name-h">
            <span className="sr-only">Catching up with </span>
            <FitTitle text={m.displayName} className="v8c-name" />
          </h1>
          <p className="v8c-hdl">
            <span>@{m.username}</span>
            {topic && (
              <>
                <i aria-hidden="true" />
                <span>{topic}</span>
              </>
            )}
          </p>
        </div>
      </div>
      {count !== null && (
        <span className="v8c-count" data-testid="v8-catch-up-count" data-none={count === 0 ? 'true' : undefined}>
          {count === 0 && <Check className="size-4" strokeWidth={2.6} aria-hidden="true" />}
          {newPostsLabel(count, more)}
        </span>
      )}
      {!m.isMe && (
        <div className="v8c-acts" data-testid="v8-catch-up-actions">
          <RelationshipButtons member={m} onChange={onChange} size="md" source="catch_up" variant="signature" />
          <V8Pill to={`/app/u/${m.username}`} tone="white" testId="v8-catch-up-see-profile">
            See profile
          </V8Pill>
        </div>
      )}
    </header>
  )
}
