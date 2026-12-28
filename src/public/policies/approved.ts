import { MEMBER_POLICY_DOCUMENTS, hasPlaceholders, isReviewVersion, policyHeader, type PolicyDocument } from './registry'
import { POLICIES_PUBLISHED } from './published'

/**
 * The texts, read from docs/policies exactly as written, and only once
 * POLICIES_PUBLISHED is true: while it is false the branch is dead code, so no
 * policy text (draft or otherwise) is in the app's bundle.
 */
const TEXTS: Record<string, string> = POLICIES_PUBLISHED
  ? (import.meta.glob(
      ['/docs/policies/interim-1.0/TERMS-OF-SERVICE.md', '/docs/policies/interim-1.0/MEMBER-PRIVACY-NOTICE.md', '/docs/policies/interim-1.0/COMMUNITY-STANDARDS.md', '/docs/policies/interim-1.0/REWARDS-RULES.md'],
      { query: '?raw', import: 'default', eager: true },
    ) as Record<string, string>)
  : {}

export type ApprovedPolicy = PolicyDocument & { version: string; effectiveDate: string; text: string }

/**
 * A document whose text is present and publishable (see registry.ts); otherwise null. A Staging review version
 * (1.5-review) is never a document's current, public text: such a file is refused, so nothing is shown.
 */
export function approvedPolicy(doc: PolicyDocument, texts: Record<string, string> = TEXTS): ApprovedPolicy | null {
  const text = texts[`/${doc.file}`]
  if (typeof text !== 'string' || !text.trim() || hasPlaceholders(text)) return null
  const header = policyHeader(text)
  return header && !isReviewVersion(header.version) ? { ...doc, ...header, text } : null
}

/** Every publishable document, in order. Empty while unpublished. */
export function approvedPolicies(texts: Record<string, string> = TEXTS): ApprovedPolicy[] {
  return MEMBER_POLICY_DOCUMENTS.map((d) => approvedPolicy(d, texts)).filter((p): p is ApprovedPolicy => p !== null)
}

export const APPROVED_MEMBER_POLICIES: ApprovedPolicy[] = approvedPolicies()

/** All four documents when every one is publishable, in order; otherwise null, so nothing is shown. */
export function completePolicySet(policies: ApprovedPolicy[] = APPROVED_MEMBER_POLICIES): ApprovedPolicy[] | null {
  return policies.length === MEMBER_POLICY_DOCUMENTS.length ? policies : null
}

/** The texts in the bundle (none while unpublished), for the tests. */
export const POLICY_TEXT_FILES: readonly string[] = Object.keys(TEXTS)
