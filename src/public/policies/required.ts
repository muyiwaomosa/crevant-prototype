import type { SupabaseClient } from '@supabase/supabase-js'
import type { RequiredVersions } from './served'

/**
 * The member document versions the database requires now (SP-ACT-001 R1.9,
 * public.app_required_policies, 20270120000000), for the register page, which
 * has no account to ask with: a map of document to version, or null while
 * none are required.
 *
 * 'unknown' when it can't be read: a database without the function (member
 * Production before the migration, docs/RELEASE-GOVERNANCE.md rule 1), an
 * error or an unexpected answer. The page then offers the versions it
 * publishes, exactly as before; the account creation hook still checks them,
 * and a refusal reads the requirement again.
 */
export async function requiredPolicyVersions(client: SupabaseClient | null | undefined): Promise<RequiredVersions | null | 'unknown'> {
  if (!client) return 'unknown'
  try {
    const { data, error } = await client.rpc('app_required_policies')
    // A missing function (PGRST202) or any other error: not known, so the page offers what it publishes, as before.
    if (error) return 'unknown'
    return toRequiredVersions(data)
  } catch {
    return 'unknown'
  }
}

/** The function's answer as a map of document to version; null for null; 'unknown' for anything else. */
export function toRequiredVersions(data: unknown): RequiredVersions | null | 'unknown' {
  if (data === null) return null
  if (!data || typeof data !== 'object' || Array.isArray(data)) return 'unknown'
  const entries = Object.entries(data as Record<string, unknown>)
  if (!entries.length || !entries.every(([, v]) => typeof v === 'string')) return 'unknown'
  return Object.fromEntries(entries) as RequiredVersions
}
