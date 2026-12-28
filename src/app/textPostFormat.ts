/**
 * SP-PRODUCT-007B-C (Porcelain, design_v2): how a text post is set, decided from its length first and then from how it
 * actually wraps. Three tiers, from the brief: short statements (about 100 characters or fewer) in the serif display
 * face at 30-36px, medium posts (about 350 or fewer) at 20-24px, and long prose at 17-19px. The character counts are
 * guides only: a post that wraps to more lines than its tier allows (a narrow phone, text zoom, long words) steps down
 * a tier (`stepDown`, measured where the text is drawn, components.tsx PostText).
 *
 * Words are never chosen for emphasis here (SP-PRODUCT-004 guardrail 1): the only emphasis is the creator's own
 * (creator_styling marks), drawn by StyledText. The tier never changes the text: paragraphs and line breaks are kept.
 */
export type TextTier = 'short' | 'medium' | 'long'

/** Around 100 characters: the upper guide for a short statement. */
export const TIER_SHORT_MAX = 100
/** Around 350 characters: the upper guide for a medium post. */
export const TIER_MEDIUM_MAX = 350

/**
 * The most lines a tier may wrap to before it steps down: about what a short statement (30-36px) or a medium post
 * (20-24px) takes on a 390px phone at its guide length, with a little room. Long prose has no budget: it clamps.
 */
export const TIER_LINE_BUDGET: Record<Exclude<TextTier, 'long'>, number> = { short: 6, medium: 11 }

/** Long prose in a list shows about this many lines before "Read more". */
export const LONG_CLAMP_LINES = 10

const length = (s: string) => [...s].length

/** The tier from the post's length alone (characters, not code units, so emoji count once). */
export function textTier(body: string): TextTier {
  const n = length(body.trim())
  if (n <= TIER_SHORT_MAX) return 'short'
  if (n <= TIER_MEDIUM_MAX) return 'medium'
  return 'long'
}

/** The next tier down, for text that wraps to more lines than its tier allows. Long is the floor. */
export function stepDown(tier: TextTier): TextTier {
  return tier === 'short' ? 'medium' : 'long'
}

/** Whether text set in `tier` that wraps to `lines` lines is over its budget (and should step down). */
export function overBudget(tier: TextTier, lines: number): boolean {
  return tier !== 'long' && lines > TIER_LINE_BUDGET[tier]
}

/**
 * Each tier's type, in rem and clamp() so browser zoom and text zoom scale it: 30-36px, 20-24px and 17-19px across
 * phone to desktop widths. Short and medium use the display face; long prose the reading face.
 */
export const TIER_CLASS: Record<TextTier, string> = {
  short: 'font-display font-normal text-[clamp(1.875rem,1.5rem+1.6vw,2.25rem)] leading-[1.12] tracking-[-0.015em]',
  medium: 'font-display font-normal text-[clamp(1.25rem,1.1rem+0.65vw,1.5rem)] leading-[1.3] tracking-[-0.005em]',
  long: 'font-sans text-[clamp(1.0625rem,1rem+0.3vw,1.1875rem)] leading-[1.55]',
}
