/**
 * Whether a Supabase answer is PostgREST's definite "function not found"
 * (PGRST202) for exactly this public function: a database older than the
 * migration that adds it (docs/RELEASE-GOVERNANCE.md, rule 1). Any other
 * error is a failure, never a reason to fall back. Kept in its own module so
 * public pages (registration, email confirmation) can use it without loading
 * the members area's data layer; re-exported by ./api.
 */
export function isMissingFunction(error: { code?: string; message?: string } | null | undefined, fn: string): boolean {
  if (!error || error.code !== 'PGRST202') return false
  const m = /^Could not find the function public\.([a-z_]+)(?:\(| without parameters)/.exec(error.message ?? '')
  return !!m && m[1] === fn
}
