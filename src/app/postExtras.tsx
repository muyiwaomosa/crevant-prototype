import { useEffect, useState } from 'react'
import { useAppApi } from './AppApiContext'
import type { PostExtras } from './api'
import { useDesignV3On } from './designV2'
import { isPostSkinId, skinField, type PostSkinChoice } from './postSkins'
import type { V8Field, V8Skin } from './v8Colour'

/**
 * Splitpost v8.1 (design_v3, 20270131600000): a post's colour skin and long-form story, read in batches like the
 * creator's styling (postStyle.tsx): every card asks for its post, the asks of one moment go in one call of up to 100,
 * and the answer is kept a minute. Only while design_v3 is on (the v8 screens are the only readers).
 *
 * Without the migration (app_post_extras missing, as on member Production until it is applied) the read answers null:
 * every post is Auto, no story shows, and Create offers neither the skin picker nor the story field.
 */

type Entry = { value: PostExtras | null; at: number }
type Store = {
  raw: Map<string, Entry>
  /** Whether the read exists: undefined until known. */
  available: boolean | undefined
  request(id: string): void
  probe(): void
  set(id: string, value: PostExtras | null): void
  subscribe(fn: () => void): () => void
}
const TTL_MS = 60_000
const stores = new WeakMap<object, Store>()

function extrasStore(api: ReturnType<typeof useAppApi>): Store {
  const known = stores.get(api)
  if (known) return known
  const queue = new Set<string>()
  const listeners = new Set<() => void>()
  let timer: ReturnType<typeof setTimeout> | null = null
  let probing = false
  const notify = () => listeners.forEach((fn) => fn())
  const store: Store = {
    raw: new Map(),
    available: api.postExtras ? undefined : false,
    request(id) {
      const have = store.raw.get(id)
      if (!api.postExtras || store.available === false || queue.has(id) || (have && Date.now() - have.at < TTL_MS)) return
      queue.add(id)
      timer ??= setTimeout(flush, 25)
    },
    probe() {
      if (store.available !== undefined || probing || !api.postExtras) return
      probing = true
      api.postExtras([]).then(
        (got) => {
          store.available = got !== null
          notify()
        },
        () => {
          // A failed probe (offline): ask again next time.
          probing = false
        },
      )
    },
    set(id, value) {
      store.raw.set(id, { value, at: Date.now() })
      notify()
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
      const got = await api.postExtras?.(ids)
      const at = Date.now()
      if (got === null || got === undefined) store.available = false
      else store.available = true
      for (const id of ids) store.raw.set(id, { value: got?.[id] ?? null, at })
    } catch {
      // An extra: the post still shows, as Auto and without its story.
    }
    notify()
  }
  stores.set(api, store)
  return store
}

function useStore(on: boolean): Store {
  const api = useAppApi()
  const store = extrasStore(api)
  const [, bump] = useState(0)
  useEffect(() => (on ? store.subscribe(() => bump((v) => v + 1)) : undefined), [store, on])
  return store
}

/** The post's skin and story, or null (Auto, no story) while unknown, off or missing. */
export function usePostExtras(postId: string | null | undefined): PostExtras | null {
  const on = useDesignV3On() && !!postId
  const store = useStore(on)
  useEffect(() => {
    if (on && postId) store.request(postId)
  }, [store, postId, on])
  if (!on || !postId) return null
  return store.raw.get(postId)?.value ?? null
}

/**
 * v8.2 Profile (Stories tab): which of these posts carry a long-form story. Null while the read is unknown, off or
 * missing (no Stories tab then); otherwise the ids whose story is not empty. The same batched, minute-long read.
 */
export function useStoryPostIds(postIds: readonly string[]): Set<string> | null {
  const on = useDesignV3On()
  const store = useStore(on)
  const key = postIds.join(',')
  useEffect(() => {
    if (!on) return
    store.probe()
    for (const id of key ? key.split(',') : []) store.request(id)
  }, [store, key, on])
  if (!on || store.available !== true) return null
  return new Set(postIds.filter((id) => !!store.raw.get(id)?.value?.story?.trim()))
}

/**
 * The post's chosen skin as already known (null: Auto or not known), without asking for it: a surface that never read
 * extras (Trending, Discover tiles) shows the skin Home or the post page read, so a post keeps its colour, and makes no
 * new read.
 */
export function useKnownPostSkin(postId: string | null | undefined): PostSkinChoice {
  const on = useDesignV3On() && !!postId
  const store = useStore(on)
  if (!on || !postId) return null
  const skin = store.raw.get(postId)?.value?.skin
  return isPostSkinId(skin) ? skin : null
}

/** The post's chosen skin (null: Auto). */
export function usePostSkin(postId: string | null | undefined): PostSkinChoice {
  const skin = usePostExtras(postId)?.skin
  return isPostSkinId(skin) ? skin : null
}

/** The field a post shows in: its chosen skin, else `auto` (today's palette or sampled colour). */
export function useSkinnedField(postId: string | null | undefined, skin: V8Skin, auto: V8Field): V8Field {
  return skinField(usePostSkin(postId), skin, auto)
}

/** Whether skins and stories can be saved here (the migration is applied): false until known. */
export function usePostExtrasAvailable(): boolean {
  const api = useAppApi()
  const on = useDesignV3On() && !!api.setPostExtras
  const store = useStore(on)
  useEffect(() => {
    if (on) store.probe()
  }, [store, on])
  return on && store.available === true
}

/** After the author saves, their own cards and page show it at once. */
export function rememberPostExtras(api: ReturnType<typeof useAppApi>, postId: string, value: PostExtras | null) {
  const store = extrasStore(api)
  store.available = true
  store.set(postId, value && (value.skin || value.story) ? value : null)
}

/** The longest story the server keeps (social.post_extras, 20270131600000). */
export const STORY_LIMIT = 20_000
