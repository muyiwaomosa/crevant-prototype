import { useEffect, useState } from 'react'
import clsx from 'clsx'
import { useAppApi } from './AppApiContext'
import { useFeaturesState } from './onboarding'
import { LinkedText } from '../lib/linkify'
import { parseTextStyle, styledRuns, type Background, type Mark, type MarkKind, type TextStyle } from './textStyle'

/**
 * SP-PRODUCT-004 2.7 (creator_styling): reading a text post's creator styling and drawing it. Read in batches like
 * takes (reactions.tsx), kept a minute, and only while both design_v2 and creator_styling are on. Every stored style
 * is checked against the text as it is now (textStyle.ts); anything that doesn't fit shows as plain text.
 */

export function useCreatorStylingOn(): boolean {
  const f = useFeaturesState()
  return f?.designV2 === true && f?.creatorStyling === true
}

type Store = {
  raw: Map<string, { value: unknown; at: number }>
  request(id: string): void
  set(id: string, value: unknown): void
  subscribe(fn: () => void): () => void
}
const TTL_MS = 60_000
const stores = new WeakMap<object, Store>()
function styleStore(api: ReturnType<typeof useAppApi>): Store {
  const known = stores.get(api)
  if (known) return known
  const queue = new Set<string>()
  const listeners = new Set<() => void>()
  let timer: ReturnType<typeof setTimeout> | null = null
  const notify = () => listeners.forEach((fn) => fn())
  const store: Store = {
    raw: new Map(),
    request(id) {
      const have = store.raw.get(id)
      if (!api.postStyles || queue.has(id) || (have && Date.now() - have.at < TTL_MS)) return
      queue.add(id)
      timer ??= setTimeout(flush, 25)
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
      const got = (await api.postStyles?.(ids)) ?? {}
      const at = Date.now()
      for (const id of ids) store.raw.set(id, { value: got[id] ?? null, at })
    } catch {
      // An extra: the post still shows, as plain text.
    }
    notify()
  }
  stores.set(api, store)
  return store
}

/** The post's creator styling, valid for its text as it is now, or null (plain). */
export function usePostStyle(postId: string, body: string, enabled: boolean): TextStyle | null {
  const api = useAppApi()
  const on = useCreatorStylingOn() && enabled
  const store = styleStore(api)
  const [, bump] = useState(0)
  useEffect(() => (on ? store.subscribe(() => bump((v) => v + 1)) : undefined), [store, on])
  useEffect(() => {
    if (on) store.request(postId)
  }, [store, postId, on])
  if (!on) return null
  return parseTextStyle(store.raw.get(postId)?.value ?? null, body)
}

/** After the author saves a style, their own cards show it at once. */
export function useRememberPostStyle(): (postId: string, style: TextStyle | null) => void {
  const api = useAppApi()
  return (postId, style) => rememberPostStyle(api, postId, style)
}
export function rememberPostStyle(api: ReturnType<typeof useAppApi>, postId: string, style: TextStyle | null) {
  styleStore(api).set(postId, style)
}

/** The card's ground for each background. Midnight also turns the card's text light (designV2.css). */
export const SURFACE: Record<Background, string> = {
  white: 'bg-card',
  seafoam: 'bg-sp-secondary-tint',
  cobalt: 'bg-brand-50',
  midnight: 'bg-brand-900',
}

const MARK_CLASS: Record<MarkKind, string> = {
  bold: 'font-extrabold',
  cobalt: 'text-[var(--sp-emphasis)]',
  underline: 'underline decoration-sp-secondary decoration-[3px] underline-offset-[5px]',
}

/** Where a segment of the post (a headline, the rest) starts in the whole text, in characters. */
export function charOffset(body: string, segment: string, from = 0): number {
  const at = body.indexOf(segment, from)
  return at < 0 ? 0 : [...body.slice(0, at)].length
}

/** A segment of the post with the creator's emphasis on the words they chose, links and @handles kept. */
export function StyledText({ text, offset, marks }: { text: string; offset: number; marks: Mark[] }) {
  const length = [...text].length
  const local = marks
    .map((m) => ({ ...m, start: Math.max(0, m.start - offset), end: Math.min(length, m.end - offset) }))
    .filter((m) => m.end > m.start)
  if (local.length === 0) return <LinkedText text={text} />
  return (
    <>
      {styledRuns(text, local).map((r, i) =>
        r.kinds.length === 0 ? (
          <LinkedText key={i} text={r.text} />
        ) : (
          <span key={i} className={clsx(r.kinds.map((k) => MARK_CLASS[k]))} data-marks={r.kinds.join(' ')}>
            <LinkedText text={r.text} />
          </span>
        ),
      )}
    </>
  )
}
