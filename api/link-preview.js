// The preview a chat app or social site shows for a shared post (docs/SHARED-POSTS.md): vercel.json sends only their link readers
// here, and only for app.splitpost.ca/p/<post>. People always get the app itself, so nothing here can break a visit.
//
// It asks post-media/public-post, exactly as the page does, and the database decides whether the post may be shown. For anything
// else (previews off, a removed post, a refusal, a slow answer) the card is Splitpost's own, which says nothing about the post.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
/** member Production (memberProduction in config/supabase-projects.json; checked by scripts/link-preview.test.mjs). */
export const PROJECT = 'https://brfdqkondnnzsguailcc.supabase.co'
const SITE = 'https://app.splitpost.ca'
const CARD = {
  title: 'Splitpost · You Create The Post. You Deserve a Split.',
  description: 'Open the link to see it on Splitpost.',
  image: 'https://www.splitpost.ca/media/brand/share-card.jpg', width: 1200, height: 630,
  alt: 'Friends around a table, beside the Splitpost logo and the headline: You Create The Post. You Deserve a Split.',
}

const esc = (v) => String(v).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
/** One line, cut between words. */
export function short(text, max) {
  const t = String(text).replace(/\s+/g, ' ').trim()
  if ([...t].length <= max) return t
  const cut = [...t].slice(0, max - 1).join('')
  return `${cut.replace(/\s+\S*$/, '') || cut}…`
}

/** What the card says about a post; Splitpost's own card for none. */
export function card(post) {
  if (!post || typeof post.displayName !== 'string') return CARD
  const m = post.media && typeof post.media === 'object' ? post.media : null
  const picture = m && typeof m.small === 'string' && m.small.startsWith('/object/sign/') ? `${PROJECT}/storage/v1${m.small}` : null
  const what = m ? (m.kind === 'video' ? 'a video' : 'a photo') : 'a post'
  const words = short(post.body ?? '', 200)
  return {
    title: `${short(post.displayName, 60)} shared ${what} on Splitpost`,
    description: words || (m && m.kind === 'video' ? 'Tap to watch it on Splitpost.' : 'Tap to see it on Splitpost.'),
    ...(picture ? { image: picture, width: null, height: null, alt: m.description || `${what === 'a video' ? 'A frame from the video' : 'The photo'} ${short(post.displayName, 60)} shared` }
      : { image: CARD.image, width: CARD.width, height: CARD.height, alt: CARD.alt }),
  }
}

export function page(id, c) {
  const url = UUID.test(id) ? `${SITE}/p/${id}` : SITE
  const tag = (k, name, v) => (v === null || v === undefined ? '' : `    <meta ${k}="${name}" content="${esc(v)}" />\n`)
  return `<!doctype html>\n<html lang="en">\n  <head>\n    <meta charset="UTF-8" />\n    <title>${esc(c.title)}</title>\n`
    + tag('name', 'robots', 'noindex') + tag('name', 'description', c.description)
    + tag('property', 'og:site_name', 'Splitpost') + tag('property', 'og:type', 'article') + tag('property', 'og:url', url)
    + tag('property', 'og:title', c.title) + tag('property', 'og:description', c.description)
    + tag('property', 'og:image', c.image) + tag('property', 'og:image:width', c.width) + tag('property', 'og:image:height', c.height) + tag('property', 'og:image:alt', c.alt)
    + tag('name', 'twitter:card', 'summary_large_image') + tag('name', 'twitter:image', c.image)
    + `  </head>\n  <body>\n    <p><a href="${esc(url)}">${esc(c.title)}</a></p>\n  </body>\n</html>\n`
}

export async function readPost(id, fetcher = fetch) {
  if (!UUID.test(id)) return null
  try {
    const res = await fetcher(`${PROJECT}/functions/v1/post-media/public-post`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, preview: true }), signal: AbortSignal.timeout(4000),
    })
    return res.ok ? await res.json() : null
  } catch {
    return null
  }
}

export default async function handler(req, res) {
  const id = typeof req.query?.id === 'string' ? req.query.id : ''
  const post = await readPost(id)
  res.statusCode = 200
  res.setHeader('Content-Type', 'text/html; charset=utf-8')
  res.setHeader('X-Robots-Tag', 'noindex')
  // Kept for a minute, so a busy group chat asks once; a post taken down is gone from new previews just as fast.
  res.setHeader('Cache-Control', post ? 'public, max-age=0, s-maxage=60' : 'no-store')
  res.end(page(id, card(post)))
}
