import { MEMBER_POLICY_DOCUMENTS, hasPlaceholders, isReviewVersion, policyHeader, type PolicyDocument, type PolicyKey } from './registry'
import { POLICIES_PUBLISHED } from './published'
import reviewTexts from 'virtual:crevant-policy-review-texts'
import { completePolicySet, type ApprovedPolicy } from './approved'

/**
 * The permanent policy safeguard (SP-ACT-001 R1.9, founder decision D13).
 *
 * On December 5, 2026 the app offered only the versions it published, while
 * the database still required the earlier ones, so members owing an
 * acceptance were stuck and sign-ups were refused
 * (docs/sp-ux-003/PRODUCTION-ACCEPTANCE.md, section 4). Now the app keeps the
 * earlier published texts (docs/policies/interim-1.0/archive, named
 * <current file name>-<version>.md) and offers, for each document, exactly
 * the version the database requires:
 *
 * - the current text when its version is the required one, even when a newer
 *   one has been deployed but isn't required yet (deploy before the
 *   requirement);
 * - otherwise the archived text of that version, loaded only when needed;
 * - and when this build doesn't carry the required version at all (the
 *   requirement moved before the deploy), nothing: the page asks the member to
 *   reload, instead of a submit that would be refused.
 *
 * Nothing is ever accepted on the member's behalf: this only decides which
 * texts are shown, and the versions sent are exactly those shown.
 * scripts/check-policy-versions.mjs (CI) fails when a version that can be
 * required has no text in the bundle.
 *
 * Staging review versions (1.5-review; scripts/policy-review.mjs) follow the
 * same rule, from their own folder (docs/policies/interim-1.0/review), which is
 * bundled only in a Staging build (POLICY_REVIEW_BUILD, vite.config.ts). A review version is
 * served only from that folder, a published version never from it, and only
 * when exactly that version is asked for: so a review text is offered only
 * while the Staging database requires it, and never on member Production,
 * whose build carries none.
 */

/** The folder of earlier published texts, kept as published. */
export const POLICY_ARCHIVE_DIR = 'docs/policies/interim-1.0/archive'

/** Loaders for the archived texts, by path (/docs/...). Not in the main bundle; empty while unpublished. */
export const ARCHIVED_POLICY_TEXTS: Record<string, () => Promise<string>> = POLICIES_PUBLISHED
  ? (import.meta.glob('/docs/policies/interim-1.0/archive/*.md', { query: '?raw', import: 'default' }) as Record<string, () => Promise<string>>)
  : {}

/** The folder of Staging review texts (never published). */
export const POLICY_REVIEW_DIR = 'docs/policies/interim-1.0/review'

/**
 * Loaders for the Staging review texts, by path (/docs/...). Only a Staging build has any: vite.config.ts provides
 * the module as a glob of the review folder there (scripts/policy-review.mjs, POLICY_REVIEW_BUILD) and as an empty map
 * in every other build, so no review text is in their bundle at all. Empty while unpublished.
 */
export const REVIEW_POLICY_TEXTS: Record<string, () => Promise<string>> = POLICIES_PUBLISHED ? reviewTexts : {}

/** Where the archived text of a document's version is kept: the current file's name, then the version. */
export function archivedPolicyFile(doc: PolicyDocument, version: string): string {
  const name = doc.file.slice(doc.file.lastIndexOf('/') + 1).replace(/\.md$/, '')
  return `${POLICY_ARCHIVE_DIR}/${name}-${version}.md`
}

/** Where the Staging review text of a document's review version is kept: the current file's name, then the version. */
export function reviewPolicyFile(doc: PolicyDocument, version: string): string {
  const name = doc.file.slice(doc.file.lastIndexOf('/') + 1).replace(/\.md$/, '')
  return `${POLICY_REVIEW_DIR}/${name}-${version}.md`
}

/** The address of one version of a document. The current version keeps the document's own address. */
export function policyVersionPath(doc: PolicyDocument, version: string): string {
  return `${doc.path}/${encodeURIComponent(version)}`
}

/**
 * An archived text as an offered document, only if its header states exactly this version and it is publishable.
 * The archive keeps published texts only: a Staging review version is never served from it.
 */
export function archivedPolicy(doc: PolicyDocument, version: string, text: unknown): ApprovedPolicy | null {
  if (isReviewVersion(version)) return null
  if (typeof text !== 'string' || !text.trim() || hasPlaceholders(text)) return null
  const header = policyHeader(text)
  if (!header || header.version !== version) return null
  return { ...doc, path: policyVersionPath(doc, version), ...header, text }
}

/** A Staging review text as an offered document: only a review version, its header stating exactly it, publishable. */
export function reviewPolicy(doc: PolicyDocument, version: string, text: unknown): ApprovedPolicy | null {
  if (!isReviewVersion(version)) return null
  if (typeof text !== 'string' || !text.trim() || hasPlaceholders(text)) return null
  const header = policyHeader(text)
  if (!header || header.version !== version) return null
  return { ...doc, path: policyVersionPath(doc, version), ...header, text }
}

export type RequiredVersions = Record<string, string>

export type PolicyOffer =
  /** The documents to show and accept, in order, each at exactly the required version (the current ones while none are required). */
  | { state: 'offer'; policies: ApprovedPolicy[] }
  /** The database requires a version this build doesn't carry: ask for a reload, offer nothing. */
  | { state: 'reload'; missing: string[] }
  /** No complete set of published texts in this build (unpublished): nothing to offer, as before. */
  | { state: 'none' }

/** The versions an offer accepts, by document: exactly the versions shown. */
export function offeredVersions(policies: ApprovedPolicy[]): Record<string, string> {
  return Object.fromEntries(policies.map((p) => [p.key, p.version]))
}

/**
 * One document at one version from this build: the current text, else the archived one; a Staging review version
 * only from the review texts (a Staging build's only).
 */
export async function servedPolicy(
  doc: PolicyDocument,
  version: string,
  current: ApprovedPolicy[] | null = completePolicySet(),
  archived: Record<string, () => Promise<string>> = ARCHIVED_POLICY_TEXTS,
  review: Record<string, () => Promise<string>> = REVIEW_POLICY_TEXTS,
): Promise<ApprovedPolicy | null> {
  if (isReviewVersion(version)) {
    const load = review[`/${reviewPolicyFile(doc, version)}`]
    if (!load) return null
    try {
      return reviewPolicy(doc, version, await load())
    } catch {
      return null
    }
  }
  const now = current?.find((p) => p.key === doc.key)
  if (now && now.version === version) return now
  const load = archived[`/${archivedPolicyFile(doc, version)}`]
  if (!load) return null
  try {
    return archivedPolicy(doc, version, await load())
  } catch {
    return null
  }
}

/**
 * What to offer for the versions the database requires (null: none required).
 * Never anything but exactly the required versions while some are required.
 */
export async function offerPolicies(
  required: RequiredVersions | null,
  current: ApprovedPolicy[] | null = completePolicySet(),
  archived: Record<string, () => Promise<string>> = ARCHIVED_POLICY_TEXTS,
  review: Record<string, () => Promise<string>> = REVIEW_POLICY_TEXTS,
): Promise<PolicyOffer> {
  if (!current) return { state: 'none' }
  if (!required) return { state: 'offer', policies: current }
  const known = new Set<string>(MEMBER_POLICY_DOCUMENTS.map((d) => d.key))
  const missing = Object.keys(required).filter((k) => !known.has(k))
  const policies: ApprovedPolicy[] = []
  for (const doc of MEMBER_POLICY_DOCUMENTS) {
    const version = required[doc.key as PolicyKey]
    // A document that isn't required (the database requires all four or none, so not expected): the current text.
    const p = typeof version === 'string' ? await servedPolicy(doc, version, current, archived, review) : current.find((c) => c.key === doc.key) ?? null
    if (p) policies.push(p)
    else missing.push(doc.key)
  }
  return missing.length ? { state: 'reload', missing } : { state: 'offer', policies }
}

/**
 * Shown instead of the documents when this build doesn't carry a required
 * version: the requirement moved before the app that carries the text was
 * deployed. Reloading picks up the new app once it is live.
 */
export const POLICY_RELOAD_MESSAGE = "Splitpost's documents are being updated. Please reload this page in a few minutes."

/** The required versions changed while the page was open, and the new ones are now shown, unaccepted. */
export const POLICY_UPDATED_MESSAGE = "Splitpost's documents were just updated. Please read the versions shown now and accept them to continue."
