// SP-UX-002 v1.3 stream S4 (20270126300000): My Interests, the topic catalog, topic pages, Popular Posts and the one
// search. Each call is behind its switch on the server (ux13_my_interests, ux13_discover) and the app calls it only
// while that switch is on.
//
// Absence: before the migration (member Production), every read answers null (PGRST202, isMissingFunction), so the
// screens show today's app; a save answers not_available.
import type { SupabaseClient } from '@supabase/supabase-js'
import { AppApiError, isMissingFunction, toAppError, toPersonCard, toPost, type DiscoverPersonCard, type Post } from '../api'
import { list, obj, str } from './foundationsCommon'

export type Sensitivity = 'standard' | 'elevated' | 'high'
export type CatalogTopic = { id: string; label: string; sensitivity: Sensitivity; synonyms: string[] }
export type CatalogInterest = CatalogTopic & { description: string | null; legacySlug: string | null; topics: CatalogTopic[] }
export type TopicCatalog = { available: boolean; interests: CatalogInterest[] }

/**
 * A pick that can no longer be chosen (such as a deprecated topic) but the member still holds: kept until they remove
 * or replace it. label, its interest's id and the ids that replace it (those that can be chosen), from the server.
 */
export type RetiredPick = { label: string; interest: string | null; replacedBy: string[] }
/** The member's own picks: interest ids ("All of") and topic ids; consented is false for a pick no consent covers. */
export type MyInterests = { available: boolean; nodes: Array<{ id: string; consented: boolean; retired?: RetiredPick }>; suggestionsOn: boolean }

export type SearchCreator = { id: string; username: string; displayName: string; followedByMe: boolean; inMyClique: boolean }
export type SearchTopic = { id: string; kind: 'interest' | 'topic'; label: string; interest: string; interestLabel: string }
export type SearchAll = { creators: SearchCreator[]; topics: SearchTopic[]; posts: Post[] }

export type PopularKind = 'photo' | 'video' | 'text'
/** A People card with whether its creator is new (social.is_new_creator: under 14 days, or 3 or fewer posts in 30 days). */
export type DiscoverCreator = DiscoverPersonCard & { isNewCreator: boolean }
export type CreatorCohort = 'new' | 'established'
/** How a topic page was opened: from a post's tag, or from anywhere else (a topic). */
export type TopicVia = 'tag' | 'topic'

export interface Ux13TopicsApi {
  /** null before 20270126300000. */
  topicCatalog(): Promise<TopicCatalog | null>
  myInterests(): Promise<MyInterests | null>
  /** Saves the whole selection. consent_required (detail: the areas) when a new sensitive pick needs consent. */
  setMyInterests(nodes: string[], consent?: boolean, suggestionsOn?: boolean | null): Promise<MyInterests>
  /**
   * A topic's or an interest's posts, newest first; pass the last post to read the next page. via 'tag' when the page
   * was opened from a post's tag (the server records the first page as a tag tap rather than a topic tap, AC-10-2).
   */
  topicPosts(node: string, after?: Post | null, via?: TopicVia | null): Promise<Post[] | null>
  popularPosts(kind?: PopularKind | null, limit?: number): Promise<Post[] | null>
  searchAll(query: string): Promise<SearchAll | null>
  /** Creators to Discover and its See All: the People cards with isNewCreator, optionally new or established only. */
  discoverCreators(cohort?: CreatorCohort | null): Promise<DiscoverCreator[] | null>
}

const SENS: Sensitivity[] = ['standard', 'elevated', 'high']
const sens = (v: unknown): Sensitivity => (SENS.includes(v as Sensitivity) ? (v as Sensitivity) : 'standard')
const strings = (v: unknown): string[] => list(v).filter((x): x is string => typeof x === 'string')

function toTopic(raw: unknown): CatalogTopic | null {
  const r = obj(raw)
  const id = str(r.id)
  const label = str(r.label)
  if (!id || !label) return null
  return { id, label, sensitivity: sens(r.sensitivity), synonyms: strings(r.synonyms) }
}

export function toTopicCatalog(data: unknown): TopicCatalog {
  const d = obj(data)
  const interests: CatalogInterest[] = []
  for (const raw of list(d.interests)) {
    const t = toTopic(raw)
    if (!t) continue
    const r = obj(raw)
    interests.push({
      ...t,
      description: str(r.description),
      legacySlug: str(r.legacy_slug),
      topics: list(r.topics).map(toTopic).filter((x): x is CatalogTopic => x !== null),
    })
  }
  return { available: d.available === true, interests }
}

export function toMyInterests(data: unknown): MyInterests {
  const d = obj(data)
  const nodes = list(d.nodes)
    .map((x) => obj(x))
    .filter((x) => typeof x.id === 'string')
    .map((x) => ({
      id: x.id as string,
      consented: x.consented === true,
      ...(x.retired === true ? { retired: { label: str(x.label) ?? (x.id as string), interest: str(x.interest), replacedBy: strings(x.replaced_by) } } : {}),
    }))
  return { available: d.available === true, nodes, suggestionsOn: d.suggestions_on !== false }
}

export function toSearchAll(data: unknown): SearchAll {
  const d = obj(data)
  const creators = list(d.creators)
    .map((x) => obj(x))
    .filter((x) => typeof x.id === 'string' && typeof x.username === 'string' && typeof x.display_name === 'string')
    .map((x) => ({
      id: x.id as string,
      username: x.username as string,
      displayName: x.display_name as string,
      followedByMe: x.followed_by_me === true,
      inMyClique: x.in_my_clique === true,
    }))
  const topics = list(d.topics)
    .map((x) => obj(x))
    .filter((x) => typeof x.id === 'string' && typeof x.label === 'string' && typeof x.interest === 'string')
    .map((x) => ({
      id: x.id as string,
      kind: x.kind === 'interest' ? ('interest' as const) : ('topic' as const),
      label: x.label as string,
      interest: x.interest as string,
      interestLabel: str(x.interest_label) ?? (x.label as string),
    }))
  const posts = list(d.posts)
    .filter((x) => !!x && typeof x === 'object' && typeof (x as { id?: unknown }).id === 'string')
    .map((x) => toPost(x as Parameters<typeof toPost>[0]))
  return { creators, topics, posts }
}

/** An error with the server's detail kept (consent_required names the areas needing consent). */
function ux13Error(error: { code?: string; message?: string; details?: string } | null): AppApiError {
  const msg = error?.message ?? ''
  if (['consent_required', 'invalid_interest', 'too_many_interests', 'not_available', 'unknown_topic', 'rate_limited', 'invalid_query'].includes(msg)) {
    const e = new AppApiError(msg)
    if (error?.details) (e as AppApiError & { detail?: string }).detail = error.details
    return e
  }
  return toAppError(error)
}

export function createUx13TopicsApi(client: SupabaseClient): Ux13TopicsApi {
  return {
    async topicCatalog() {
      const { data, error } = await client.rpc('app_topic_catalog')
      if (error) {
        if (isMissingFunction(error, 'app_topic_catalog')) return null
        throw ux13Error(error)
      }
      return toTopicCatalog(data)
    },
    async myInterests() {
      const { data, error } = await client.rpc('app_my_interests')
      if (error) {
        if (isMissingFunction(error, 'app_my_interests')) return null
        throw ux13Error(error)
      }
      return toMyInterests(data)
    },
    async setMyInterests(nodes, consent = false, suggestionsOn = null) {
      const { data, error } = await client.rpc('app_set_my_interests', { p_nodes: nodes, p_consent: consent, p_suggestions_on: suggestionsOn })
      if (error) {
        if (isMissingFunction(error, 'app_set_my_interests')) throw new AppApiError('not_available')
        throw ux13Error(error)
      }
      return toMyInterests(data)
    },
    async topicPosts(node, after, via) {
      const { data, error } = await client.rpc('app_topic_posts', {
        p_node: node,
        p_before_at: after?.createdAt ?? null,
        p_before_id: after?.id ?? null,
        p_limit: 20,
        p_via: via ?? null,
      })
      if (error) {
        if (isMissingFunction(error, 'app_topic_posts')) return null
        throw ux13Error(error)
      }
      return ((data ?? []) as Array<Parameters<typeof toPost>[0]>).map(toPost)
    },
    async popularPosts(kind, limit = 20) {
      const { data, error } = await client.rpc('app_popular_posts', { p_kind: kind ?? null, p_limit: limit })
      if (error) {
        if (isMissingFunction(error, 'app_popular_posts')) return null
        throw ux13Error(error)
      }
      return ((data ?? []) as Array<Parameters<typeof toPost>[0]>).map(toPost)
    },
    async discoverCreators(cohort) {
      const { data, error } = await client.rpc('app_discover_creators', { p_cohort: cohort ?? null, p_limit: 30 })
      if (error) {
        if (isMissingFunction(error, 'app_discover_creators')) return null
        throw ux13Error(error)
      }
      return ((data ?? []) as Array<Record<string, unknown>>).map((r) => ({ ...toPersonCard(r), isNewCreator: r.is_new_creator === true }))
    },
    async searchAll(query) {
      const { data, error } = await client.rpc('app_search_all', { p_query: query })
      if (error) {
        if (isMissingFunction(error, 'app_search_all')) return null
        throw ux13Error(error)
      }
      return toSearchAll(data)
    },
  }
}
