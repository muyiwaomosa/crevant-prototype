// SP-MVP-EXT-001 round 3, stream T (migration 20270112000000): the member's
// own copy of what shapes their Discover, for their data access copy: what
// matters to them (with consents), their creator profile, the observed creator
// summary permissions and their Discover settings (behavioural personalisation,
// perspectives). Works whatever the switches; own data only.
// No screen uses this yet. Absence: null before the migration (member Production).
import type { SupabaseClient } from '@supabase/supabase-js'
import { isMissingFunction, toAppError } from '../api'

export const PERSONALISATION_COPY_RPC = 'app_my_personalisation_copy'

export type DiscoverSettingsCopy = {
  /** Whether the member ever saved Discover settings. */
  stored: boolean
  behavioural: boolean
  behaviouralSince: string | null
  perspectives: Array<{ id: string; label: string | null }>
  updatedAt: string | null
  learned: string[]
}

export type PersonalisationCopy = {
  generatedAt: string | null
  focus: unknown
  creatorProfile: unknown
  observedSummaryConsent: unknown
  discoverSettings: DiscoverSettingsCopy
}

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {})
const str = (v: unknown): string | null => (typeof v === 'string' ? v : null)

export function toPersonalisationCopy(data: unknown): PersonalisationCopy {
  const d = obj(data)
  const s = obj(d.discover_settings)
  return {
    generatedAt: str(d.generated_at),
    focus: d.focus ?? null,
    creatorProfile: d.creator_profile ?? null,
    observedSummaryConsent: d.observed_summary_consent ?? null,
    discoverSettings: {
      stored: s.stored === true,
      behavioural: s.behavioural === true,
      behaviouralSince: str(s.behavioural_since),
      perspectives: Array.isArray(s.perspectives)
        ? s.perspectives.map((p) => ({ id: String(obj(p).id ?? ''), label: str(obj(p).label) })).filter((p) => p.id)
        : [],
      updatedAt: str(s.updated_at),
      learned: Array.isArray(s.learned) ? s.learned.filter((x): x is string => typeof x === 'string') : [],
    },
  }
}

/** The member's own personalisation copy; null before 20270112000000. */
export async function fetchMyPersonalisationCopy(client: SupabaseClient): Promise<PersonalisationCopy | null> {
  const { data, error } = await client.rpc('app_my_personalisation_copy')
  if (error) {
    if (isMissingFunction(error, PERSONALISATION_COPY_RPC)) return null
    throw toAppError(error)
  }
  return toPersonalisationCopy(data)
}
