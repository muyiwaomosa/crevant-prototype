// SP-MVP-EXT-001 stream D (FR-01 foundations): the member app's calls to the
// intentional Discover ranking (migration 20270111000000, switch
// goal_discover, created off; docs/sp-mvp-ext-001/16-DISCOVER-RANKING.md).
// discover.tsx calls it only while goal_discover is on; otherwise Discover keeps app_discover_feed.
//
// Absence: before the migration (member Production) every read answers null
// and the setter throws discover_ranking_unavailable. While the switch is
// off the server answers available: false with no items (the caller keeps
// today's Discover), and refuses to turn anything on; turning off and
// clearing always work.
import type { SupabaseClient } from '@supabase/supabase-js'
import { AppApiError, isMissingFunction, toAppError, toPost, type DiscoverTier, type TieredPost } from '../api'

type RpcError = { code?: string; message?: string; details?: string } | null

export const DISCOVER_RANKING_RPCS = [
  'app_discover_for_you',
  'app_discover_ranking_settings',
  'app_set_discover_ranking_settings',
  'app_clear_discover_ranking_settings',
] as const

/** Why an item is in For you, for the member's own screen (never a score). */
export type DiscoverExplanationKind = 'interest' | 'activity' | 'new_creator' | 'explore' | 'fallback'
export type DiscoverExplanation = { kind: DiscoverExplanationKind; label: string | null; text: string }

export type RankedDiscoverPost = TieredPost & {
  /** The signal that placed it: declared_interest, aspiration, dimension, dimension_interest, capability, behavioural, cold_start, explore or fallback. */
  source: string
  /** Signal codes only (no weights or scores). */
  signals: string[]
  explanation: DiscoverExplanation
}

export type DiscoverForYou = {
  /** False while the goal_discover switch is off: keep today's Discover. */
  available: boolean
  /** ranked, or fallback (no declarations: today's Discover, unchanged). */
  mode: 'ranked' | 'fallback' | null
  configVersion: string | null
  /** Whether the founder approved the active parameter values (FR-01). */
  approved: boolean
  items: RankedDiscoverPost[]
}

export type DiscoverPerspective = { id: string; label: string | null }

export type DiscoverRankingSettings = {
  available: boolean
  /** Whether Discover may also use what the member saved, commented on or reposted (default off). */
  behavioural: boolean
  behaviouralSince: string | null
  perspectives: DiscoverPerspective[]
  /** Interest labels Discover learned (only while available and behavioural). */
  learned: string[]
  updatedAt: string | null
}

const KINDS: ReadonlySet<string> = new Set(['interest', 'activity', 'new_creator', 'explore', 'fallback'])
const CODES: ReadonlySet<string> = new Set(['discover_ranking_unavailable', 'invalid_discover_setting', 'rate_limited'])

const str = (v: unknown): string | null => (typeof v === 'string' ? v : null)
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {})

function toExplanation(raw: unknown, reason: string | null): DiscoverExplanation {
  const e = obj(raw)
  const kind = str(e.kind)
  return {
    kind: (kind && KINDS.has(kind) ? kind : 'explore') as DiscoverExplanationKind,
    label: str(e.label),
    text: str(e.text) ?? reason ?? '',
  }
}

/** One item: the post as Discover shows it, with its tier, source, signal codes and explanation. Malformed items are dropped. */
export function toRankedDiscoverPost(raw: unknown): RankedDiscoverPost | null {
  const r = obj(raw)
  if (typeof r.id !== 'string' || typeof r.author_id !== 'string' || typeof r.author_username !== 'string'
      || typeof r.author_display_name !== 'string' || typeof r.created_at !== 'string') return null
  const post = toPost({
    id: r.id,
    author_id: r.author_id,
    author_username: r.author_username,
    author_display_name: r.author_display_name,
    body: str(r.body) ?? '',
    created_at: r.created_at,
    like_count: typeof r.like_count === 'number' || typeof r.like_count === 'string' ? r.like_count : 0,
    comment_count: typeof r.comment_count === 'number' || typeof r.comment_count === 'string' ? r.comment_count : 0,
    liked_by_me: r.liked_by_me === true,
    author_in_my_clique: r.author_in_my_clique === true,
    is_mine: r.is_mine === true,
    media: r.media,
    reason: str(r.reason),
    topic: str(r.topic),
  })
  return {
    ...post,
    tier: (Number(r.tier) === 2 ? 2 : 1) as DiscoverTier,
    source: str(r.source) ?? 'explore',
    signals: list(r.signals).filter((s): s is string => typeof s === 'string'),
    explanation: toExplanation(r.explanation, str(r.reason)),
  }
}

export function toDiscoverForYou(data: unknown): DiscoverForYou {
  const d = obj(data)
  const mode = str(d.mode)
  return {
    available: d.available === true,
    mode: mode === 'ranked' || mode === 'fallback' ? mode : null,
    configVersion: str(d.config_version),
    approved: d.approved === true,
    items: d.available === true ? list(d.items).map(toRankedDiscoverPost).filter((x): x is RankedDiscoverPost => x !== null) : [],
  }
}

export function toDiscoverRankingSettings(data: unknown): DiscoverRankingSettings {
  const d = obj(data)
  const perspectives: DiscoverPerspective[] = []
  for (const raw of list(d.perspectives)) {
    const p = obj(raw)
    const id = str(p.id)
    if (id) perspectives.push({ id, label: str(p.label) })
  }
  return {
    available: d.available === true,
    behavioural: d.behavioural === true,
    behaviouralSince: str(d.behavioural_since),
    perspectives,
    learned: list(d.learned).filter((s): s is string => typeof s === 'string'),
    updatedAt: str(d.updated_at),
  }
}

function fail(error: RpcError, fn: string): never {
  if (isMissingFunction(error, fn)) throw new AppApiError('discover_ranking_unavailable')
  const msg = error?.message ?? ''
  if (CODES.has(msg)) throw new AppApiError(msg)
  throw toAppError(error)
}

/** For you, ranked; null before 20270111000000 (keep today's Discover). available false while switched off. */
export async function fetchDiscoverForYou(client: SupabaseClient, limit = 30): Promise<DiscoverForYou | null> {
  const { data, error } = await client.rpc('app_discover_for_you', { p_limit: limit })
  if (error) {
    if (isMissingFunction(error, 'app_discover_for_you')) return null
    fail(error, 'app_discover_for_you')
  }
  return toDiscoverForYou(data)
}

/** The member's own Discover ranking choices (also their access copy); null before 20270111000000. */
export async function fetchDiscoverRankingSettings(client: SupabaseClient): Promise<DiscoverRankingSettings | null> {
  const { data, error } = await client.rpc('app_discover_ranking_settings')
  if (error) {
    if (isMissingFunction(error, 'app_discover_ranking_settings')) return null
    fail(error, 'app_discover_ranking_settings')
  }
  return toDiscoverRankingSettings(data)
}

/** Sets behavioural personalisation and perspectives. discover_ranking_unavailable before the migration, or when turning on while off. */
export async function setDiscoverRankingSettings(
  client: SupabaseClient,
  choice: { behavioural: boolean; perspectives: string[] },
): Promise<DiscoverRankingSettings> {
  const { data, error } = await client.rpc('app_set_discover_ranking_settings', {
    p_behavioural: choice.behavioural,
    p_perspectives: choice.perspectives,
  })
  if (error) fail(error, 'app_set_discover_ranking_settings')
  return toDiscoverRankingSettings(data)
}

/** Deletes the member's Discover ranking choices; null before the migration (nothing is stored to clear). */
export async function clearDiscoverRankingSettings(client: SupabaseClient): Promise<DiscoverRankingSettings | null> {
  const { data, error } = await client.rpc('app_clear_discover_ranking_settings')
  if (error) {
    if (isMissingFunction(error, 'app_clear_discover_ranking_settings')) return null
    fail(error, 'app_clear_discover_ranking_settings')
  }
  return toDiscoverRankingSettings(data)
}
