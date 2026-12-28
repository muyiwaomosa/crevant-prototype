import { Link } from 'react-router-dom'
import { Plus } from 'lucide-react'
import type { Post } from '../api'
import { useAppApi } from '../AppApiContext'
import { useLoad } from '../components'
import { useFeaturesState } from '../onboarding'
import { firstName } from '../reactionChooser'
import { ReactionThumbArt, thumbFromTake } from './reactionThumb'

const kindLabel = (r: Post) => (r.media?.kind === 'photo' ? 'photo reaction' : 'reaction')

/**
 * The post's reactions (app_post_takes, the first page), each a corner frame with its maker's name, then "Yours" where
 * the member may react. Nothing while reactions are off or the read is missing; nothing at all under a post nobody has
 * reacted to that the member can't react to either.
 */
export function PostReactionsRail({ post, canReact, onReact, exclude, title, read }: { post: Pick<Post, 'id' | 'author' | 'media'>; canReact: boolean; onReact?: () => void; exclude?: string; title?: string; /** The same read, where the page around it already made it. */ read?: { data: Post[] | null | undefined; error: unknown } }) {
  const api = useAppApi()
  const on = useFeaturesState()?.reactions === true
  const own = useLoad(async () => (on && !read && api.postTakes ? await api.postTakes(post.id) : null), [api, post.id, on, !read])
  const takes = read ?? own
  if (!on || takes.data === null || takes.error !== null) return null
  const list = (takes.data ?? []).filter((r) => r.id !== exclude)
  const loading = takes.data === undefined
  const yours = canReact && !!onReact
  if (!loading && list.length === 0 && !yours) return null
  return (
    <section className="v8o-rxrail" aria-labelledby={`rx-${post.id}`} data-testid="v8-post-reactions">
      <h2 id={`rx-${post.id}`} className="v8o-rxrail-t">
        {title ?? 'Reactions'}
        {!title && list.length > 0 && <span className="sr-only">{`, ${list.length}`}</span>}
      </h2>
      {loading ? (
        <p className="v8o-muted" role="status">
          Loading reactions…
        </p>
      ) : (
        <ul className="v8o-rxs" data-testid="v8-reaction-list">
          {list.map((r) => (
            <li key={r.id}>
              <Link to={`/app/post/${r.id}`} state={{ play: true }} className="v8o-rxs-i" aria-label={`${r.author.displayName}’s ${kindLabel(r)}`} data-testid="v8-reaction-item">
                <span className="v8o-rxs-art">
                  <ReactionThumbArt d={{ ...thumbFromTake(r, null), creator: post.author, original: post.media ? ({ ...post, body: '', createdAt: '' } as Post) : null }} size="card" />
                </span>
                <span className="v8o-rxs-n" aria-hidden="true">
                  {firstName(r.author.displayName)}
                </span>
              </Link>
            </li>
          ))}
          {yours && (
            <li>
              <button type="button" className="v8o-rxs-i" onClick={onReact} aria-label="Add your reaction" data-testid="v8-add-yours">
                <span className="v8o-rxs-art v8o-rxs-add" aria-hidden="true">
                  <Plus />
                </span>
                <span className="v8o-rxs-n" aria-hidden="true">
                  Yours
                </span>
              </button>
            </li>
          )}
        </ul>
      )}
    </section>
  )
}
