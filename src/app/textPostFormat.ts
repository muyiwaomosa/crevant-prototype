/**
 * SP-PRODUCT-004 Phase 2 (design_v2), VISUAL-BASELINE.md: how a text post is set, decided only from its length and
 * its first line break. Words are never chosen for emphasis here (founder guardrail 1); the headline is only ever
 * the post's own short, separated first line (guardrail 2); display type is for short posts only (guardrail 3).
 */
export type TextPostFormat =
  | { kind: 'statement'; size: 'xl' | 'lg'; text: string }
  | { kind: 'headline'; headline: string; rest: string }
  | { kind: 'reading'; text: string }

export const STATEMENT_XL_MAX = 60
export const STATEMENT_LG_MAX = 140
export const HEADLINE_MIN = 3
export const HEADLINE_MAX = 72

const length = (s: string) => [...s].length

export function formatTextPost(body: string): TextPostFormat {
  const text = body.trim()
  const breakAt = text.indexOf('\n')
  if (breakAt > 0) {
    const first = text.slice(0, breakAt).trim()
    const rest = text.slice(breakAt + 1).trim()
    const n = length(first)
    if (rest !== '' && n >= HEADLINE_MIN && n <= HEADLINE_MAX) return { kind: 'headline', headline: first, rest }
  }
  const n = length(text)
  if (n <= STATEMENT_XL_MAX) return { kind: 'statement', size: 'xl', text }
  if (n <= STATEMENT_LG_MAX) return { kind: 'statement', size: 'lg', text }
  return { kind: 'reading', text }
}
