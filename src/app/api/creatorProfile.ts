// SP-MVP-EXT-001 stream A (foundations): the creator profile store
// (20270104200000, CR-03 to CR-06): sharing purposes, subjects and topics,
// outcomes, self-declared background (never verified), a short background
// description, and what the creator chose to show. Everything is private
// until shown. No screen uses it yet; outcomes are stored whatever purposes
// are chosen, and the screen decides when to ask for them.
//
// Absence: before the migration (member Production) the reads return null,
// clearing does nothing and returns null, and saving throws
// creator_profile_unavailable. While the creator_profiles switch is off the
// server returns available: false with nothing in it and refuses saving;
// clearing still works.
import type { SupabaseClient } from '@supabase/supabase-js'
import { isMissingFunction } from '../api'
import { foundationsError, list, obj, str, type RpcError } from './foundationsCommon'

export type ProfileItem = { id: string; label: string | null }
export type ProfileSubject = ProfileItem & { kind: 'interest' | 'topic' }
export type BackgroundItem = {
  type: string
  typeLabel: string | null
  subject: string | null
  subjectLabel: string | null
  /** Always true: Splitpost verifies nobody. */
  selfDeclared: true
  /** The creator's own read only. */
  public?: boolean
  consentTextId?: string | null
  consentedAt?: string | null
}
export type Visibility = { purposes: boolean; subjects: boolean; outcomes: boolean; description: boolean }
export type CreatorProfile = {
  available: boolean
  purposes: ProfileItem[]
  subjects: ProfileSubject[]
  outcomes: ProfileItem[]
  background: BackgroundItem[]
  description: string | null
  /** The creator's own read only (null in the public read). */
  visibility: Visibility | null
}
export type BackgroundChoice = { type: string; subject?: string | null; public?: boolean; consentTextId?: string | null }
export type CreatorProfileChanges = {
  purposes?: string[]
  subjects?: string[]
  outcomes?: string[]
  background?: BackgroundChoice[]
  /** At most 200 characters of plain text (DESCRIPTION_MAX); null or blank clears it. */
  description?: string | null
  visibility?: Partial<Visibility>
}

/** The background description limit: 200 characters, the database check since 20270108000000 (direction P17). */
export const DESCRIPTION_MAX = 200

const items = (v: unknown): ProfileItem[] =>
  list(v).flatMap((raw) => {
    const o = obj(raw)
    const id = str(o.id)
    return id ? [{ id, label: str(o.label) }] : []
  })

export function toCreatorProfile(data: unknown): CreatorProfile {
  const d = obj(data)
  const subjects: ProfileSubject[] = list(d.subjects).flatMap((raw) => {
    const o = obj(raw)
    const id = str(o.id), kind = str(o.kind)
    return id && (kind === 'interest' || kind === 'topic') ? [{ id, kind, label: str(o.label) }] : []
  })
  const background: BackgroundItem[] = list(d.background).flatMap((raw) => {
    const o = obj(raw)
    const type = str(o.type)
    if (!type) return []
    const b: BackgroundItem = { type, typeLabel: str(o.type_label), subject: str(o.subject), subjectLabel: str(o.subject_label), selfDeclared: true }
    if ('public' in o) b.public = o.public === true
    if ('consent_text_id' in o) b.consentTextId = str(o.consent_text_id)
    if ('consented_at' in o) b.consentedAt = str(o.consented_at)
    return [b]
  })
  const v = d.visibility && typeof d.visibility === 'object' ? obj(d.visibility) : null
  return {
    available: d.available === true,
    purposes: items(d.purposes),
    subjects,
    outcomes: items(d.outcomes),
    background,
    description: str(d.description),
    visibility: v ? { purposes: v.purposes === true, subjects: v.subjects === true, outcomes: v.outcomes === true, description: v.description === true } : null,
  }
}

/** The payload app_set_creator_profile takes: only the sections given. */
export function toProfilePayload(c: CreatorProfileChanges): Record<string, unknown> {
  const p: Record<string, unknown> = {}
  if (c.purposes) p.purposes = c.purposes
  if (c.subjects) p.subjects = c.subjects
  if (c.outcomes) p.outcomes = c.outcomes
  if (c.background) {
    p.background = c.background.map((b) => ({
      type: b.type,
      ...(b.subject ? { subject: b.subject } : {}),
      public: b.public === true,
      ...(b.consentTextId ? { consent_text_id: b.consentTextId } : {}),
    }))
  }
  if (c.description !== undefined) p.description = c.description === null ? null : c.description.trim() || null
  if (c.visibility) p.visibility = Object.fromEntries(Object.entries(c.visibility).filter(([, x]) => typeof x === 'boolean'))
  return p
}

function fail(error: RpcError, fn: string): never {
  throw foundationsError(error, fn, 'creator_profile_unavailable')
}

/** The creator's own profile; null before 20270104200000. */
export async function fetchMyCreatorProfile(client: SupabaseClient): Promise<CreatorProfile | null> {
  const { data, error } = await client.rpc('app_my_creator_profile')
  if (error) {
    if (isMissingFunction(error, 'app_my_creator_profile')) return null
    fail(error, 'app_my_creator_profile')
  }
  return toCreatorProfile(data)
}

/** What a creator chose to show (nothing for a member not visible to the viewer); null before 20270104200000. */
export async function fetchCreatorProfile(client: SupabaseClient, memberId: string): Promise<CreatorProfile | null> {
  const { data, error } = await client.rpc('app_creator_profile', { p_member: memberId })
  if (error) {
    if (isMissingFunction(error, 'app_creator_profile')) return null
    fail(error, 'app_creator_profile')
  }
  return toCreatorProfile(data)
}

/** Replaces the sections given; the others are kept. */
export async function saveCreatorProfile(client: SupabaseClient, changes: CreatorProfileChanges): Promise<CreatorProfile> {
  const { data, error } = await client.rpc('app_set_creator_profile', { p_profile: toProfilePayload(changes) })
  if (error) fail(error, 'app_set_creator_profile')
  return toCreatorProfile(data)
}

/** Deletes the whole creator profile (social.creator_topics is not touched); null before 20270104200000. */
export async function clearCreatorProfile(client: SupabaseClient): Promise<CreatorProfile | null> {
  const { data, error } = await client.rpc('app_clear_creator_profile')
  if (error) {
    if (isMissingFunction(error, 'app_clear_creator_profile')) return null
    fail(error, 'app_clear_creator_profile')
  }
  return toCreatorProfile(data)
}
