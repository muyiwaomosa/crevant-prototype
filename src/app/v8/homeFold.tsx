import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { Post, PostReactionInfo } from '../api'
import { usePostReactions } from '../reactions'

/**
 * v8.1 Home (design_v3): consolidated reactions. A post and, one after another, separate reaction posts to that same
 * post used to fill the feed. Now a reaction whose original is ALSO in the loaded feed is folded into that original's
 * reactions strip (V8ReactionStrip, v8/HomeReactions.tsx) instead of appearing as its own feed item; the member opens
 * it there and watches or reads it inline. A reaction whose original is not in the feed still shows on its own, so
 * reactions stay discoverable.
 *
 * Client-side only: the decision reads what the cards already read (the batched post reactions read, the same ids
 * the cards ask for: nothing extra), and the server's lists, paging, counts and rules are untouched (a folded reaction
 * still counts for paging). Folding only ever HIDES a card; it never records a view, a like or anything else: a
 * folded reaction's card is not mounted, so none of its tracking runs until the member opens it in the strip, where
 * it is the ordinary post card (the same view, reading and video code paths as anywhere in the feed).
 *
 * A reaction folds only into an original whose strip is actually on screen (each strip registers itself), so a
 * reaction is never folded away into nothing: no strip (an original with no counted reactions, a creator-styled post,
 * an original that is itself folded) means it stays a card. A reaction that has already scrolled above the screen is
 * kept where it is when its original arrives later (an older page), so the page never jumps under the member's
 * finger.
 */

export type FoldDecision = { folded: Map<string, string>; into: Map<string, Post[]> }

/**
 * Which posts fold into which original (pure). `posts` in feed order; `info` the batched reactions read; `rails` the
 * originals whose strip is on screen. A post folds when it is a live reaction ('available') whose original is another
 * post of the same feed with a strip. Each original's folded reactions keep the feed's order.
 */
export function foldReactions(posts: readonly Post[], info: ReadonlyMap<string, PostReactionInfo | null>, rails: ReadonlySet<string>): FoldDecision {
  const ids = new Set(posts.map((p) => p.id))
  const folded = new Map<string, string>()
  const into = new Map<string, Post[]>()
  // The first reaction to an original that is not itself in the feed: the later ones fold into it (one post, swiped).
  const leads = new Map<string, string>()
  for (const p of posts) {
    const r = info.get(p.id)?.reaction
    const original = r && r.state === 'available' ? r.original : null
    if (!original || original.id === p.id || folded.has(p.id)) continue
    const here = ids.has(original.id)
    if (here && !rails.has(original.id)) continue
    const lead = leads.get(original.id)
    if (!here && (lead === undefined || lead === p.id)) {
      leads.set(original.id, p.id)
      continue
    }
    const target = here ? original.id : lead!
    folded.set(p.id, target)
    const list = into.get(target)
    if (list) {
      if (!list.some((x) => x.id === p.id)) list.push(p)
    } else into.set(target, [p])
  }
  return { folded, into }
}

type Ctx = {
  report(key: string, posts: readonly Post[]): void
  registerRail(originalId: string): () => void
  isFolded(id: string): boolean
  foldedInto(originalId: string): readonly Post[]
  foldedIds: ReadonlySet<string>
  known(id: string): boolean
}

const FoldContext = createContext<Ctx | null>(null)
/** The longest a card waits for the reactions read before it shows anyway (well under the 2 seconds a view needs). */
export const HOLD_MS = 800
const EMPTY: readonly Post[] = []

/** Home's feed (design_v3 on): the lists report their posts, the strips register, and the cards ask whether they fold. */
export function ReactionFoldProvider({ on, children }: { on: boolean; children: ReactNode }) {
  const [lists, setLists] = useState<ReadonlyMap<string, readonly Post[]>>(() => new Map())
  const [rails, setRails] = useState<ReadonlyMap<string, number>>(() => new Map())
  const all = useMemo(() => {
    const seen = new Set<string>()
    const out: Post[] = []
    for (const list of lists.values()) for (const p of list) if (!seen.has(p.id)) (seen.add(p.id), out.push(p))
    return out
  }, [lists])
  const { info, settled } = usePostReactions(
    all.map((p) => p.id),
    on,
  )
  const railSet = useMemo(() => new Set([...rails.keys()]), [rails])
  const ids = useMemo(() => new Set(all.map((p) => p.id)), [all])
  const decision = foldReactions(all, info, railSet)
  const report = useCallback((key: string, posts: readonly Post[]) => {
    setLists((m) => {
      const before = m.get(key)
      if (before && before.length === posts.length && before.every((p, i) => p === posts[i])) return m
      const next = new Map(m)
      next.set(key, posts)
      return next
    })
  }, [])
  const registerRail = useCallback((id: string) => {
    setRails((m) => new Map(m).set(id, (m.get(id) ?? 0) + 1))
    return () =>
      setRails((m) => {
        const next = new Map(m)
        const n = (next.get(id) ?? 1) - 1
        if (n <= 0) next.delete(id)
        else next.set(id, n)
        return next
      })
  }, [])
  const ctx: Ctx | null = on
    ? {
        report,
        registerRail,
        isFolded: (id) => decision.folded.has(id),
        foldedInto: (id) => decision.into.get(id) ?? EMPTY,
        foldedIds: new Set(decision.folded.keys()),
        // Reactions unknown or off (nothing to read): every post is known at once. A reaction whose original is in the
        // feed with reactions of its own waits for that original's strip to come on screen (and fold it).
        known: (id) => {
          // Not reported by its list yet (the first frame): hold.
          if (!ids.has(id)) return false
          if (settled && info.size === 0) return true
          if (!info.has(id)) return false
          if (decision.folded.has(id)) return true
          const r = info.get(id)?.reaction
          const o = r && r.state === 'available' ? r.original : null
          if (!o || o.id === id || !ids.has(o.id)) return true
          const oi = info.get(o.id)
          return oi !== undefined && !((oi?.takes ?? 0) > 0 && !railSet.has(o.id))
        },
      }
    : null
  return <FoldContext.Provider value={ctx}>{children}</FoldContext.Provider>
}

/** A list on Home tells the fold which posts it shows (in feed order), under its own key. */
export function useReportFoldList(key: string, posts: readonly Post[]): void {
  const ctx = useContext(FoldContext)
  const report = ctx?.report
  const sig = posts.map((p) => p.id).join(',')
  const latest = useRef(posts)
  latest.current = posts
  useEffect(() => {
    report?.(key, latest.current)
  }, [report, key, sig])
}

/** A strip on screen under an original: reactions to it in the feed may fold into it. */
export function useRegisterRail(originalId: string): void {
  const register = useContext(FoldContext)?.registerRail
  useEffect(() => register?.(originalId), [register, originalId])
}

/** The reactions folded into this original's strip (feed order); none off Home. */
export function useFoldedInto(originalId: string): readonly Post[] {
  return useContext(FoldContext)?.foldedInto(originalId) ?? EMPTY
}

/** Whether a post is folded into its original's strip (false off Home). */
export function useIsFolded(id: string): boolean {
  return useContext(FoldContext)?.isFolded(id) ?? false
}

/**
 * Around each feed item on Home: renders it, or nothing once it is folded into its original's strip. A card already
 * scrolled above the screen when it would fold stays (sticky for this list), so content above the member's place is
 * never removed while they read.
 */
export function FoldGate({ id, children }: { id: string; children: ReactNode }) {
  const folded = useIsFolded(id)
  // Until the batched reactions read has answered for this post (at most HOLD_MS), it is not mounted: a reaction about
  // to fold never flashes up as a card, and is never observed for a view, before it folds.
  const known = useContext(FoldContext)?.known(id) ?? true
  const [late, setLate] = useState(false)
  useEffect(() => {
    if (known) return
    const t = setTimeout(() => setLate(true), HOLD_MS)
    return () => clearTimeout(t)
  }, [known])
  const box = useRef<HTMLDivElement>(null)
  const kept = useRef<boolean | null>(null)
  if (folded && kept.current === null) {
    // Read once, as the card is about to fold (its DOM is still the last one painted).
    const r = box.current?.getBoundingClientRect()
    kept.current = !!r && r.height > 0 && r.top < 0
  }
  if (!folded) kept.current = null
  if (!known && !late) return <div data-fold-id={id} data-pending="true" hidden className="v8h-fold" />
  const hide = folded && !kept.current
  return (
    <div ref={box} data-fold-id={id} data-folded={hide ? 'true' : undefined} hidden={hide || undefined} className="v8h-fold">
      {hide ? null : children}
    </div>
  )
}

/** Whether Home's reaction folding is on here (Home's feed with design_v3 on). */
export function useFoldOn(): boolean {
  return useContext(FoldContext) !== null
}

const NONE: ReadonlySet<string> = new Set()
/** The ids folded away on Home right now (empty off Home). */
export function useIsFoldedSet(): ReadonlySet<string> {
  return useContext(FoldContext)?.foldedIds ?? NONE
}

/** Around a reaction post that shares its card with others to the same video: which one shows, and the way to the rest. */
export type ReactionGroup = { count: number; at: number; go: (to: number) => void; names: readonly string[] }
export const ReactionGroupContext = createContext<ReactionGroup | null>(null)
