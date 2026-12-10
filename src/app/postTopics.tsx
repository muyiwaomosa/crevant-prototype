import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import type { PostTopicTag } from './api'
import { useAppApi } from './AppApiContext'
import { useFeaturesState } from './onboarding'

/**
 * SP-UX-002 v1.3 stream S2 (post and views): the approved post layout, behind
 * the switch ux13_post_layout. Off (or absent, or while the switches load)
 * means every post renders exactly as before.
 */
export function usePostLayout(): boolean {
  return useFeaturesState()?.ux13PostLayout === true
}

/**
 * A topic's page (`/app/topics/:interest/:topic`; the pages themselves are
 * stream S4's). Null when either id is not a plain taxonomy id (e.g.
 * "int.food", "top.budget_travel"), so a malformed answer never builds a
 * route; the tag is then shown without a link. Until S4's routes exist, the
 * link lands on the app's own "not found" page, never outside the app.
 */
const TAXONOMY_ID = /^[a-z0-9][a-z0-9._-]{0,79}$/
export function topicPath(tag: Pick<PostTopicTag, 'id' | 'interest'>): string | null {
  if (!TAXONOMY_ID.test(tag.id) || !TAXONOMY_ID.test(tag.interest)) return null
  return `/app/topics/${encodeURIComponent(tag.interest)}/${encodeURIComponent(tag.id)}`
}

/**
 * The public tags of every card on screen, fetched in batches like the
 * viewer counts (postInsights.tsx): each card asks for its post, the store
 * waits 25 ms, then reads every post asked for in one call (app_post_topics),
 * so a page of cards is one read, never one per card. One store per API; a
 * post's tags are kept for two minutes.
 */
type TopicStore = {
  tags: Map<string, { list: PostTopicTag[]; at: number }>
  request(id: string): void
  subscribe(fn: () => void): () => void
}
const TOPIC_TTL_MS = 120_000
const NONE: PostTopicTag[] = []
const topicStores = new WeakMap<object, TopicStore>()

function topicStore(api: ReturnType<typeof useAppApi>): TopicStore {
  const known = topicStores.get(api)
  if (known) return known
  const queue = new Set<string>()
  const listeners = new Set<() => void>()
  let timer: ReturnType<typeof setTimeout> | null = null
  const store: TopicStore = {
    tags: new Map(),
    request(id) {
      const have = store.tags.get(id)
      if (!api.postTopics || queue.has(id) || (have && Date.now() - have.at < TOPIC_TTL_MS)) return
      queue.add(id)
      timer ??= setTimeout(flush, 25)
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
      const got = (await api.postTopics?.(ids)) ?? {}
      const at = Date.now()
      for (const id of ids) store.tags.set(id, { list: got[id] ?? NONE, at })
    } catch {
      // Tags are an extra: the card still shows, without them.
    }
    for (const fn of listeners) fn()
  }
  topicStores.set(api, store)
  return store
}

/** A post's public tags (empty while loading, without any, or when `enabled` is false: then nothing is read). */
export function usePostTopics(postId: string, enabled: boolean): PostTopicTag[] {
  const api = useAppApi()
  const store = topicStore(api)
  const [, bump] = useState(0)
  useEffect(() => (enabled ? store.subscribe(() => bump((v) => v + 1)) : undefined), [store, enabled])
  useEffect(() => {
    if (enabled) store.request(postId)
  }, [store, postId, enabled])
  return enabled ? (store.tags.get(postId)?.list ?? NONE) : NONE
}

const tagClass = 'inline-flex min-h-[30px] items-center rounded-full bg-sp-topic-chip px-[11px] text-caption font-semibold text-sp-secondary-text'

/**
 * The chosen topics, under the caption (approved baseline, PostAnatomy 6): up
 * to three seafoam chips, each opening its topic page. Public: the server
 * returns topic ids and labels only.
 */
export function PostTags({ tags, className }: { tags: PostTopicTag[]; className?: string }) {
  if (tags.length === 0) return null
  return (
    <ul className={`flex flex-wrap gap-1.5 ${className ?? ''}`} aria-label="Topics" data-testid="post-tags">
      {tags.map((t) => {
        const to = topicPath(t)
        return (
          <li key={t.id}>
            {to ? (
              <Link
                to={to}
                // A tag tap (AC-10-2): the topic page tells the server it was opened from a post's tag.
                state={{ via: 'tag' }}
                className={`${tagClass} hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500`}
                data-testid="post-tag"
              >
                {t.label}
              </Link>
            ) : (
              <span className={tagClass} data-testid="post-tag">
                {t.label}
              </span>
            )}
          </li>
        )
      })}
    </ul>
  )
}
