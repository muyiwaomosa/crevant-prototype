// How a post looks (design_v3): two whole looks, kept side by side so either can be the one everyone sees.
//
//   mix     "The conversation" with the cover's reactions (founder, Dec 28, 2026: "let's use B now with the reaction of
//           A"): who posted above a clean photo, who reacted on the photo, the caption and the actions under it.
//           Its styles are mix.css, on top of feed.css.
//   cover   "The cover" (released Dec 28, 2026): who, the caption and who reacted all on the photo. feed.css alone.
//
// Going back to the cover for everyone is this one line. On one device, adding ?posts=cover (or ?posts=mix) to any address
// shows that look there until the other is asked for, so the two can be compared on the live app.
export type PostLook = 'cover' | 'mix'
export const DEFAULT_POST_LOOK: PostLook = 'mix'

export const POST_LOOK_KEY = 'splitpost.posts'
const isLook = (v: string | null): v is PostLook => v === 'cover' || v === 'mix'

export function postLook(): PostLook {
  try {
    const asked = new URLSearchParams(window.location.search).get('posts')
    if (isLook(asked)) {
      if (asked === DEFAULT_POST_LOOK) window.localStorage.removeItem(POST_LOOK_KEY)
      else window.localStorage.setItem(POST_LOOK_KEY, asked)
      return asked
    }
    const kept = window.localStorage.getItem(POST_LOOK_KEY)
    if (isLook(kept)) return kept
  } catch {
    // No storage on this device (private browsing): the look everyone sees.
  }
  return DEFAULT_POST_LOOK
}
