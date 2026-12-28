import { V8_DARK_BLOCKS, V8_INK, V8_LIGHT_BLOCKS, V8_WHITE, contrastRatio, hexToHls, mixHex, type V8Field, type V8Skin } from './v8Colour'

/**
 * Splitpost v8.1 (design_v3): the post colour skins a creator may choose in Create.
 *
 * "Auto" (no stored skin, the default) is today's behaviour: the palette colour rotating through the feed in the light
 * skin, the colour sampled from the photo in the dark skin. Every post published before v8.1 is Auto, so it gets the
 * upgraded design with nothing stored. The eight curated skins come from the v8 palette (cobalt and seafoam first: the
 * brand), each with a light and a dark version. Every text pair (the text on the block, on its strip and on its pill)
 * is at least 4.5:1 (WCAG AA), computed in postSkins.test.ts for each skin in both app skins.
 *
 * The ids are stored on the server (social.post_extras.skin, 20270131600000), which accepts only these ids: keep the
 * two lists the same (postSkins.test.ts reads the migration's check).
 */

export const POST_SKIN_IDS = ['cobalt', 'seafoam', 'coral', 'saffron', 'violet', 'forest', 'berry', 'midnight'] as const
export type PostSkinId = (typeof POST_SKIN_IDS)[number]
/** What a creator picks: a curated skin, or Auto (null: nothing stored). */
export type PostSkinChoice = PostSkinId | null

export const POST_SKIN_LABELS: Record<PostSkinId, string> = {
  cobalt: 'Cobalt',
  seafoam: 'Seafoam',
  coral: 'Coral',
  saffron: 'Saffron',
  violet: 'Violet',
  forest: 'Forest',
  berry: 'Berry',
  midnight: 'Midnight',
}

export function isPostSkinId(v: unknown): v is PostSkinId {
  return typeof v === 'string' && (POST_SKIN_IDS as readonly string[]).includes(v)
}

/** A field from a colour and its text colour: the strip and pill a step darker (white text) or lighter (navy text). */
function field(colour: string, text: string, over: Partial<Pick<V8Field, 'strip' | 'pill'>> = {}): V8Field {
  const white = text === V8_WHITE
  return {
    field: colour,
    text,
    strip: over.strip ?? (white ? mixHex(colour, '#000000', 0.2) : mixHex(colour, V8_WHITE, 0.36)),
    pill: over.pill ?? (white ? mixHex(colour, '#000000', 0.22) : mixHex(colour, V8_WHITE, 0.4)),
    hue: Math.round(hexToHls(colour)[0] * 360),
    source: 'palette',
  }
}

/** Each curated skin, in the light app skin and the dark one. */
export const POST_SKINS: Record<PostSkinId, Record<V8Skin, V8Field>> = {
  cobalt: { light: V8_LIGHT_BLOCKS[0], dark: V8_DARK_BLOCKS[0] },
  seafoam: { light: V8_LIGHT_BLOCKS[3], dark: field('#127A6B', V8_WHITE) },
  coral: { light: V8_LIGHT_BLOCKS[1], dark: V8_DARK_BLOCKS[1] },
  saffron: { light: V8_LIGHT_BLOCKS[2], dark: field('#E8A317', V8_INK) },
  violet: { light: V8_LIGHT_BLOCKS[4], dark: V8_DARK_BLOCKS[3] },
  forest: { light: field('#0F6E4C', V8_WHITE), dark: V8_DARK_BLOCKS[2] },
  berry: { light: field('#B4235A', V8_WHITE), dark: field('#C2185B', V8_WHITE) },
  // Midnight steps lighter for its strip and pill, so they still read as parts of the block.
  midnight: {
    light: field('#101A36', V8_WHITE, { strip: '#1B2A55', pill: '#243566' }),
    dark: field('#1B2A55', V8_WHITE, { strip: '#243566', pill: '#2C3E78' }),
  },
}

/** The field for a post: its chosen skin, or `auto` (today's palette or sampled colour) when it has none. */
export function skinField(choice: PostSkinChoice | undefined, skin: V8Skin, auto: V8Field): V8Field {
  return choice && isPostSkinId(choice) ? POST_SKINS[choice][skin] : auto
}

/** For tests and the contrast table: every pair in a field and its ratio. */
export function fieldContrasts(f: V8Field): { block: number; strip: number; pill: number } {
  return { block: contrastRatio(f.text, f.field), strip: contrastRatio(f.text, f.strip), pill: contrastRatio(f.text, f.pill) }
}
