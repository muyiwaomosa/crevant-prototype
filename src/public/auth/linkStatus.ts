import type { SupabaseClient } from '@supabase/supabase-js'

/**
 * The early capacity check (SP-ACT-001 R1.7, 20270119000000): one coarse word
 * for a registration link, asked when the link opens and again before the
 * sign-up, so a full or paused registration is said before the password.
 * The account creation hook and the claim still check everything.
 *
 * null means "not known": a database without the function (member Production
 * before the migration), an error or an unexpected answer. Registration then
 * proceeds exactly as before.
 */
export type LinkStatus = 'ok' | 'full' | 'paused' | 'referrer_limit' | 'invalid'
const STATUSES: LinkStatus[] = ['ok', 'full', 'paused', 'referrer_limit', 'invalid']

export async function registrationLinkStatus(client: SupabaseClient | null | undefined, code: string): Promise<LinkStatus | null> {
  if (!client) return null
  try {
    const { data, error } = await client.rpc('app_registration_link_status', { p_code: code })
    // A missing function (PGRST202) or any other error: not known, so registration goes on as before; the sign-up still checks.
    if (error) return null
    return STATUSES.find((s) => s === data) ?? null
  } catch {
    return null
  }
}
