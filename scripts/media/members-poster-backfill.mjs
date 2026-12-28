// Posters for existing videos on MEMBER PRODUCTION: the founder-authorised one-off run (SP-PRODUCT-007, Dec 23;
// docs/sp-product-007/PRODUCTION-POSTER-BACKFILL.md). The member Production poster workflow
// (.github/workflows/members-poster-backfill.yml) runs this on a GitHub runner.
//
//   PRODUCTION_POSTER_KEY=... node scripts/media/members-poster-backfill.mjs --limit <1-25> [--out <dir>]
//   node scripts/media/members-poster-backfill.mjs --closed-check
//
// It uses the same loop as the Staging run (backfill in poster-backfill.mjs: one representative frame per video, read
// with ffmpeg through a counting proxy, sent back to post-media's poster-backfill route, which records a poster only while
// there is none). What differs is only how it reaches member Production: the project comes only from
// config/supabase-projects.json (memberProduction); every request carries the temporary poster key in its own header
// (x-production-poster-key) and the exact phrase naming that project (x-poster-backfill-confirm). The route refuses
// anything else, and refuses everything once the founder unsets the key.
//
// --closed-check needs no key and changes nothing: it asks the route to list videos three ways (no key, a random key,
// and a Staging-style sample media key) and passes only if every one is refused (404). The workflow runs it once the
// founder has revoked the temporary key, as proof that the route is closed again.
import { randomBytes } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { backfill, MAX_RUN } from './poster-backfill.mjs'

export const confirmPhrase = (ref) => `BACKFILL POSTERS ON ${ref}`

/** The three calls --closed-check makes, each of which must be refused. None carries a real key. */
export function closedCheckCalls(ref) {
  const confirm = { 'x-poster-backfill-confirm': confirmPhrase(ref), 'x-poster-step': 'list', 'x-poster-limit': '1' }
  return [
    { name: 'no key', headers: { ...confirm } },
    { name: 'a random poster key', headers: { ...confirm, 'x-production-poster-key': randomBytes(24).toString('hex') } },
    { name: 'a Staging-style call (sample media key only)', headers: { 'x-sample-media-key': randomBytes(24).toString('hex'), 'x-poster-step': 'list', 'x-poster-limit': '1' } },
  ]
}

const arg = (name) => {
  const i = process.argv.indexOf(`--${name}`)
  return i >= 0 ? process.argv[i + 1] : undefined
}

async function main() {
  const fail = (msg) => {
    console.error(`REFUSED: ${msg}`)
    process.exit(1)
  }
  const projects = JSON.parse(readFileSync(new URL('../../config/supabase-projects.json', import.meta.url), 'utf8'))
  const ref = projects.memberProduction?.ref
  if (!ref || !/^[a-z0-9]{20}$/.test(ref)) fail('no member Production project in config/supabase-projects.json')
  if (ref === projects.staging?.ref) fail('member Production and staging must differ')
  const base = `https://${ref}.supabase.co`
  const endpoint = `${base}/functions/v1/post-media/poster-backfill`
  const post = async (headers, body) => {
    const res = await fetch(endpoint, { method: 'POST', redirect: 'error', headers, body })
    return { status: res.status, body: await res.json().catch(() => ({})) }
  }

  if (process.argv.includes('--closed-check')) {
    let open = 0
    for (const c of closedCheckCalls(ref)) {
      const r = await post(c.headers)
      console.log(`${c.name}: ${r.status}${r.status === 404 ? ' (refused)' : ' (NOT refused)'}`)
      if (r.status !== 404) open++
    }
    if (open) fail(`the poster route answered ${open} of 3 calls without the key: it is not closed`)
    console.log('The member Production poster route is closed: every call without the temporary credential was refused.')
    return
  }

  const key = (process.env.PRODUCTION_POSTER_KEY ?? '').trim()
  if (key.length < 32) fail('PRODUCTION_POSTER_KEY is not set (at least 32 characters)')
  const limit = Number(arg('limit'))
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_RUN) fail(`--limit must be 1 to ${MAX_RUN}`)
  const out = arg('out')
  const call = (headers, body) => post({ 'x-production-poster-key': key, 'x-poster-backfill-confirm': confirmPhrase(ref), ...headers }, body)
  const summary = await backfill({ call, origin: `${base}/storage/v1`, limit })
  if (out) writeFileSync(join(out, 'poster-backfill.json'), `${JSON.stringify(summary, null, 2)}\n`)
  console.log(`${summary.stored} of ${summary.tried} posters stored on member Production; ${(summary.bytesRead / 1048576).toFixed(2)} MB read in all (${(summary.averageBytesRead / 1024).toFixed(0)} KB a video on average).`)
  if (summary.refused) fail(`${summary.refused}; ${summary.tried} tried before it`)
  if (summary.tried > 0 && summary.stored === 0) process.exit(1)
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop())) await main()
