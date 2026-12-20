/**
 * The four member documents shown at registration (docs/policies/README.md,
 * the gating rule): what each is called, where it is served, and the file in
 * docs/policies whose text is published as is. React-free.
 *
 * A text's version and effective date come from its own header line
 * ("Version: 1.0-interim | Effective date: ..."), so whatever version the
 * approved files carry is the one shown, accepted and recorded. A text counts
 * as publishable only when its version is 1.0 or later and not marked draft,
 * and no placeholder is left unfilled. Anything else in the text (including a
 * "not legally reviewed" label) is rendered exactly as written.
 */
export type PolicyKey = 'terms' | 'privacy' | 'standards' | 'rewards'

export type PolicyDocument = { key: PolicyKey; title: string; path: string; file: string }

export const MEMBER_POLICY_DOCUMENTS: readonly PolicyDocument[] = [
  { key: 'terms', title: 'Terms of Service', path: '/terms', file: 'docs/policies/interim-1.0/TERMS-OF-SERVICE.md' },
  { key: 'privacy', title: 'Member Privacy Notice', path: '/member-privacy', file: 'docs/policies/interim-1.0/MEMBER-PRIVACY-NOTICE.md' },
  { key: 'standards', title: 'Community Standards', path: '/community-standards', file: 'docs/policies/interim-1.0/COMMUNITY-STANDARDS.md' },
  { key: 'rewards', title: 'Rewards Rules', path: '/rewards-rules', file: 'docs/policies/interim-1.0/REWARDS-RULES.md' },
]

/**
 * A publishable version: 1.0 or later, optionally with a label (1.0-interim).
 * Drafts are numbered 0.x. The database accepts the same form
 * (ops.policy_requirements, 20261229000000).
 */
export const PUBLISHABLE_VERSION = /^[1-9][0-9]{0,3}\.[0-9]{1,4}(-[a-z0-9]{1,16})?$/

/**
 * A Staging review label (1.5-review): a draft the founder is reviewing on
 * Staging, never a published version. It is never the current text of a
 * document (approved.ts), never in the archive of published texts, and its
 * text is bundled only in a Staging build and offered only while the database
 * requires exactly that version (served.ts). The same rule as
 * scripts/policy-review.mjs.
 */
export const REVIEW_VERSION = /^[1-9][0-9]{0,3}\.[0-9]{1,4}-review[a-z0-9]{0,10}$/

export function isReviewVersion(version: string): boolean {
  return REVIEW_VERSION.test(version)
}

export type PolicyHeader = { version: string; effectiveDate: string }

/** The version and effective date from a text's header line, or null if it isn't publishable. */
export function policyHeader(text: string): PolicyHeader | null {
  const v = /^[*_]*Version[*_]*:?[*_]*\s*([0-9][0-9A-Za-z.-]*)\s*(\(([^)]*)\))?/im.exec(text)
  if (!v || !PUBLISHABLE_VERSION.test(v[1]) || /draft/i.test(v[3] ?? '')) return null
  const d = /Effective date[*_]*:?[*_]*\s*([^|\n]+)/i.exec(text)
  const effectiveDate = d ? d[1].trim().replace(/[*_]+$/, '').trim() : ''
  if (!effectiveDate) return null
  return { version: v[1], effectiveDate }
}

/**
 * Placeholders that must be filled before publishing (docs/policies/README.md,
 * section 4). A text with any of them is not publishable.
 */
export const UNFILLED_PLACEHOLDERS: readonly RegExp[] = [
  /\[(Legal entity name|Registered address|Privacy contact email|Support contact email|Effective date|Processing locations)\]/i,
  /\[(parameter|Retention period):/i,
  // The interim policies' own placeholders (docs/policies/interim-1.0): the founder fills each one before publishing.
  /FOUNDER TO CONFIRM/i,
  // The SP-ACT-001 drafts' date placeholder (docs/sp-act-001/policy-drafts/PUBLICATION-PLAN.md, step 1.4).
  /\[to be set on publication\]/i,
]

export function hasPlaceholders(text: string): boolean {
  return UNFILLED_PLACEHOLDERS.some((re) => re.test(text))
}

/** Whether a text can be published: a publishable version and date, no unfilled placeholder. */
export function publishable(text: string): boolean {
  return policyHeader(text) !== null && !hasPlaceholders(text)
}
