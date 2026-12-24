import type { Post, PostReactionInfo, ReactionOriginal } from './api'

/** Several takes by the member's Clique on one post, shown together on Home. */
export type ReactionRail = { original: ReactionOriginal; takes: Post[] }
export type FoldedReactions = {
  /** By the id of the newest take: the rail stands where that take would. */
  rails: ReadonlyMap<string, ReactionRail>
  /** The other takes in those rails, not listed again below. */
  folded: ReadonlySet<string>
}

/**
 * Design v6, "Several Clique reactions to one post fold into one rail". Only takes already in Home's own list, in its
 * own order: nothing is added, and nothing newer is pushed down, because the rail takes its newest take's place. Two
 * different people at least; one person's takes, suggestions and takes whose original is gone stay ordinary cards.
 */
export function foldReactions(posts: Post[], infoOf: (id: string) => PostReactionInfo | null | undefined): FoldedReactions {
  const groups = new Map<string, ReactionRail>()
  const seen = new Set<string>()
  for (const p of posts) {
    if (seen.has(p.id)) continue
    seen.add(p.id)
    if (!p.authorInMyClique || p.isMine || p.suggestion) continue
    const r = infoOf(p.id)?.reaction
    if (r?.state !== 'available' || !r.original) continue
    const group = groups.get(r.original.id)
    if (group) group.takes.push(p)
    else groups.set(r.original.id, { original: r.original, takes: [p] })
  }
  const rails = new Map<string, ReactionRail>()
  const folded = new Set<string>()
  for (const g of groups.values()) {
    if (new Set(g.takes.map((t) => t.author.id)).size < 2) continue
    rails.set(g.takes[0].id, g)
    for (const t of g.takes.slice(1)) folded.add(t.id)
  }
  return { rails, folded }
}
