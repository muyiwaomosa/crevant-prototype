// SP-MVP-EXT-001 stream A (foundations): the member read of the active
// taxonomy version (20270104000000, public.app_taxonomy). Reference data, no
// personal data. No screen uses it yet.
//
// Absence: before the migration (member Production), fetchTaxonomy returns
// null; while no version is active or neither the focus_areas nor the
// creator_profiles switch is on it returns available: false and empty lists.
import type { SupabaseClient } from '@supabase/supabase-js'
import { isMissingFunction, toAppError } from '../api'
import { list, obj, str } from './foundationsCommon'

export type TaxonomyKind =
  | 'dimension' | 'domain' | 'focus_area' | 'outcome' | 'capability' | 'topic' | 'interest' | 'purpose' | 'format'
  | 'perspective' | 'intent' | 'sharing_intent' | 'background_type' | 'question'
export type Sensitivity = 'standard' | 'elevated' | 'high'

export type TaxonomyNode = {
  id: string
  kind: TaxonomyKind
  parent: string | null
  label: string
  /** The member-facing wording, when it differs from the label. */
  memberLabel: string | null
  description: string | null
  synonyms: string[]
  sensitivity: Sensitivity
  /** The social.topics slug an interest maps to. */
  legacySlug: string | null
  sortOrder: number | null
}
export type TaxonomyMapping = { from: string; relation: string; to: string }
export type Taxonomy = { available: boolean; release: string | null; nodes: TaxonomyNode[]; mappings: TaxonomyMapping[] }

const SENSITIVITIES: Sensitivity[] = ['standard', 'elevated', 'high']

export function toTaxonomy(data: unknown): Taxonomy {
  const d = obj(data)
  const nodes: TaxonomyNode[] = []
  for (const raw of list(d.nodes)) {
    const n = obj(raw)
    const id = str(n.id)
    const kind = str(n.kind)
    const label = str(n.label)
    if (!id || !kind || !label) continue
    nodes.push({
      id,
      kind: kind as TaxonomyKind,
      parent: str(n.parent),
      label,
      memberLabel: str(n.member_label),
      description: str(n.description),
      synonyms: list(n.synonyms).filter((s): s is string => typeof s === 'string'),
      sensitivity: SENSITIVITIES.includes(n.sensitivity as Sensitivity) ? (n.sensitivity as Sensitivity) : 'standard',
      legacySlug: str(n.legacy_slug),
      sortOrder: typeof n.sort_order === 'number' ? n.sort_order : null,
    })
  }
  const mappings: TaxonomyMapping[] = []
  for (const raw of list(d.mappings)) {
    const m = obj(raw)
    const from = str(m.from), relation = str(m.relation), to = str(m.to)
    if (from && relation && to) mappings.push({ from, relation, to })
  }
  return { available: d.available === true, release: str(d.release), nodes, mappings }
}

/** The active taxonomy; null before 20270104000000 is applied. */
export async function fetchTaxonomy(client: SupabaseClient): Promise<Taxonomy | null> {
  const { data, error } = await client.rpc('app_taxonomy')
  if (error) {
    if (isMissingFunction(error, 'app_taxonomy')) return null
    throw toAppError(error)
  }
  return toTaxonomy(data)
}
