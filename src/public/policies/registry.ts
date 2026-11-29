import approvals from './approved-policies.json'

/**
 * The four member documents shown at registration (docs/policies/README.md,
 * the gating rule): what each is called, where it is served, and whether an
 * approved version exists. React-free, so src/entry.ts can use it.
 *
 * A document counts as approved only when approved-policies.json gives it a
 * version (not a 0.x draft number) and an effective date. Its text
 * (text/<key>.md) is checked separately (approved.ts): text that still
 * carries draft markers is never served. Today none is approved, so no policy
 * page exists anywhere and nothing links to one.
 */
export type PolicyKey = 'terms' | 'privacy' | 'standards' | 'rewards'

export type PolicyDocument = { key: PolicyKey; title: string; path: string; draft: string }

export const MEMBER_POLICY_DOCUMENTS: readonly PolicyDocument[] = [
  { key: 'terms', title: 'Terms of Use', path: '/terms', draft: 'docs/policies/TERMS-OF-USE-DRAFT.md' },
  { key: 'privacy', title: 'Member Privacy Notice', path: '/member-privacy', draft: 'docs/policies/PRIVACY-NOTICE-MEMBER-DRAFT.md' },
  { key: 'standards', title: 'Community Standards', path: '/community-standards', draft: 'docs/policies/COMMUNITY-STANDARDS-DRAFT.md' },
  { key: 'rewards', title: 'Rewards Rules', path: '/rewards-rules', draft: 'docs/policies/REWARDS-RULES-DRAFT.md' },
]

export type PolicyApproval = { version: string; effectiveDate: string }
export type Approvals = Partial<Record<PolicyKey, unknown>>

/** An approved version looks like 1.0 or 1.2 (drafts are numbered 0.x). */
export const APPROVED_VERSION = /^[1-9]\d*\.\d+$/
const DATE = /^\d{4}-\d{2}-\d{2}$/

export function policyApproval(key: PolicyKey, from: Approvals = approvals as Approvals): PolicyApproval | null {
  const a = from[key] as { version?: unknown; effectiveDate?: unknown } | null | undefined
  if (!a || typeof a !== 'object') return null
  if (typeof a.version !== 'string' || !APPROVED_VERSION.test(a.version)) return null
  if (typeof a.effectiveDate !== 'string' || !DATE.test(a.effectiveDate)) return null
  return { version: a.version, effectiveDate: a.effectiveDate }
}

/**
 * Markers that only a draft carries (docs/policies/README.md, sections 4 and
 * 5). Text containing any of them is treated as not approved.
 */
export const DRAFT_MARKERS: readonly RegExp[] = [
  /\bDRAFT\b/,
  /not legally reviewed/i,
  /not approved/i,
  /not in force/i,
  /review note/i,
  /PROPOSED, pending/i,
  /\[(Legal entity name|Registered address|Privacy contact email|Support contact email|Effective date|Processing locations)\]/i,
  /\[(parameter|Retention period):/i,
]

export function looksLikeDraft(text: string): boolean {
  return DRAFT_MARKERS.some((re) => re.test(text))
}

/** The paths of documents with an approved version (served on the member app address). Empty today. */
export function approvedPolicyPaths(from: Approvals = approvals as Approvals): string[] {
  return MEMBER_POLICY_DOCUMENTS.filter((d) => policyApproval(d.key, from)).map((d) => d.path)
}
