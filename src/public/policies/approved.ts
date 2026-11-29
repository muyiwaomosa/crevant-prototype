import { MEMBER_POLICY_DOCUMENTS, looksLikeDraft, policyApproval, type Approvals, type PolicyDocument } from './registry'
import approvals from './approved-policies.json'

/**
 * The approved texts, exactly as approved (Markdown, rendered by PolicyText).
 * None exists yet: the drafts live in docs/policies and are never bundled.
 */
const TEXTS = import.meta.glob('./text/*.md', { query: '?raw', import: 'default', eager: true }) as Record<string, string>

export type ApprovedPolicy = PolicyDocument & { version: string; effectiveDate: string; text: string }

/** A document that is approved and whose text is present and free of draft markers; otherwise null. */
export function approvedPolicy(doc: PolicyDocument, from: Approvals = approvals as Approvals, texts: Record<string, string> = TEXTS): ApprovedPolicy | null {
  const approval = policyApproval(doc.key, from)
  const text = texts[`./text/${doc.key}.md`]
  if (!approval || typeof text !== 'string' || !text.trim() || looksLikeDraft(text)) return null
  return { ...doc, ...approval, text }
}

/** Every approved document, in order. Empty today. */
export function approvedPolicies(from: Approvals = approvals as Approvals, texts: Record<string, string> = TEXTS): ApprovedPolicy[] {
  return MEMBER_POLICY_DOCUMENTS.map((d) => approvedPolicy(d, from, texts)).filter((p): p is ApprovedPolicy => p !== null)
}

export const APPROVED_MEMBER_POLICIES: ApprovedPolicy[] = approvedPolicies()

/** All four documents when every one is approved, in order; otherwise null, so registration can't show them. */
export function completePolicySet(policies: ApprovedPolicy[] = APPROVED_MEMBER_POLICIES): ApprovedPolicy[] | null {
  return policies.length === MEMBER_POLICY_DOCUMENTS.length ? policies : null
}

/** The bundled text files, for the tests. */
export const POLICY_TEXT_FILES: readonly string[] = Object.keys(TEXTS)
