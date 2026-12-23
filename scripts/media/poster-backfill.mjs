// Posters for existing videos on STAGING (SP-PRODUCT-007, 20270130700000): the founder's Staging poster workflow
// (.github/workflows/staging-sample-media-upload.yml, batch posters-run-<N>) runs this on a GitHub runner.
//
//   SAMPLE_MEDIA_KEY=... node scripts/media/poster-backfill.mjs --limit <1-25> [--out <dir>]
//
// For at most --limit published videos without a poster (newest first, as the database lists them), it asks the
// post-media Edge Function's keyed poster-backfill route for a short signed link, reads one representative frame with
// ffmpeg (a second in, the most typical of the next 30 frames; only the bytes ffmpeg asks for are read, through a local
// counting proxy, so the run reports the real transfer), and sends that frame back to be stored as the poster. The
// server runs the photo checks, writes the path the database chose, and records the poster only while there is none:
// running it again never replaces a poster and simply moves on.
//
// Staging only: the project comes only from config/supabase-projects.json (staging), and the key is sent only to that
// project's functions address. Nothing here plays a video, records a view, a session or an award, or prints a link, a
// path, a member or the key. Each video is logged by the first eight characters of its upload id.
import { spawn } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
export const MAX_RUN = 25
export const MAX_LIST = 10
export const MAX_FRAME_BYTES = 1_500_000

const arg = (name) => {
  const i = process.argv.indexOf(`--${name}`)
  return i >= 0 ? process.argv[i + 1] : undefined
}

/** The ffmpeg arguments for one representative frame: a second in (or the start of a shorter video), at most 1280 px wide. */
export function frameArgs(input, output, seek = 1) {
  return ['-hide_banner', '-loglevel', 'error', '-nostdin', '-ss', String(seek), '-i', input, '-an', '-sn',
    '-vf', "thumbnail=30,scale='min(1280,iw)':-2", '-frames:v', '1', '-q:v', '4', '-y', output]
}

/** Which listed videos to try next: those not tried before, in the database's order, at most `room`. */
export function nextBatch(listed, tried, room) {
  return listed.filter((v) => UUID.test(v.uploadId) && typeof v.src === 'string' && v.src.startsWith('/object/sign/post-videos/') && !tried.has(v.uploadId)).slice(0, Math.max(0, room))
}

/** A local proxy that forwards ffmpeg's range requests to one signed link and counts the bytes it reads. */
function countingProxy(origin) {
  let target = null
  let bytes = 0
  const server = createServer(async (req, res) => {
    if (!target || req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(404).end()
      return
    }
    try {
      const up = await fetch(target, { method: req.method, redirect: 'error', headers: req.headers.range ? { Range: req.headers.range } : {} })
      const headers = {}
      for (const h of ['content-type', 'content-length', 'content-range', 'accept-ranges']) if (up.headers.get(h)) headers[h] = up.headers.get(h)
      res.writeHead(up.status, headers)
      if (!up.body || req.method === 'HEAD') {
        res.end()
        return
      }
      const reader = up.body.getReader()
      res.on('close', () => reader.cancel().catch(() => {}))
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        bytes += value.length
        if (!res.write(value)) await new Promise((r) => res.once('drain', r))
      }
      res.end()
    } catch {
      if (!res.headersSent) res.writeHead(502)
      res.end()
    }
  })
  return {
    listen: () => new Promise((r) => server.listen(0, '127.0.0.1', () => r(`http://127.0.0.1:${server.address().port}/video.mp4`))),
    use: (src) => {
      target = `${origin}${src}`
      bytes = 0
    },
    read: () => bytes,
    close: () => new Promise((r) => server.close(r)),
  }
}

const run = (cmd, args) => new Promise((resolve) => {
  const p = spawn(cmd, args, { stdio: ['ignore', 'ignore', 'pipe'] })
  let err = ''
  p.stderr.on('data', (d) => (err += d))
  const t = setTimeout(() => p.kill('SIGKILL'), 120_000)
  p.on('close', (code) => {
    clearTimeout(t)
    resolve({ code, err: err.trim().split('\n').slice(-1)[0] ?? '' })
  })
})

/**
 * The loop, with every outside call given: `call(headers, body)` reaches the poster-backfill route, `origin` is the
 * Storage address the signed links are relative to. Returns the summary; never throws for one video's failure.
 */
export async function backfill({ call, origin, limit, log = console.log }) {
  const work = mkdtempSync(join(tmpdir(), 'posters-'))
  const proxy = countingProxy(origin)
  const local = await proxy.listen()
  const tried = new Set()
  const results = []
  let refused = null
  try {
    while (results.length < limit) {
      const room = limit - results.length
      const listed = await call({ 'x-poster-step': 'list', 'x-poster-limit': String(Math.min(MAX_LIST, room + tried.size)) })
      if (listed.status !== 200) {
        refused = `the list was refused: ${listed.status} ${listed.body.error ?? ''}`
        break
      }
      const batch = nextBatch(Array.isArray(listed.body.videos) ? listed.body.videos : [], tried, room)
      if (batch.length === 0) break
      for (const v of batch) {
        tried.add(v.uploadId)
        const id = v.uploadId.slice(0, 8)
        const started = Date.now()
        const frame = join(work, `${v.uploadId}.jpg`)
        const size = () => {
          try {
            return readFileSync(frame).length
          } catch {
            return 0
          }
        }
        proxy.use(v.src)
        let r = await run('ffmpeg', frameArgs(local, frame, 1))
        let bytesRead = proxy.read()
        if (r.code !== 0 || size() === 0) {
          // A video shorter than a second: its first frames instead.
          proxy.use(v.src)
          r = await run('ffmpeg', frameArgs(local, frame, 0))
          bytesRead += proxy.read()
        }
        const frameBytes = size()
        if (r.code !== 0 || frameBytes === 0 || frameBytes > MAX_FRAME_BYTES) {
          results.push({ id, outcome: 'no_frame', bytesRead, ms: Date.now() - started })
          log(`${id}  no frame (${r.err.slice(0, 80) || `${frameBytes} B`}), read ${bytesRead} B`)
          continue
        }
        const stored = await call({ 'x-poster-step': 'store', 'x-upload-id': v.uploadId, 'Content-Type': 'image/jpeg' }, readFileSync(frame))
        const outcome = stored.status === 200 ? 'stored' : `refused_${stored.body.error ?? stored.status}`
        const posterBytes = stored.body.bytes ?? 0
        results.push({ id, outcome, bytesRead, frameBytes, posterBytes, ms: Date.now() - started })
        log(`${id}  ${outcome.padEnd(18)} read ${String(bytesRead).padStart(9)} B, frame ${String(frameBytes).padStart(7)} B, poster ${String(posterBytes).padStart(6)} B, ${Date.now() - started} ms`)
      }
    }
  } finally {
    await proxy.close()
    rmSync(work, { recursive: true, force: true })
  }
  const stored = results.filter((r) => r.outcome === 'stored').length
  const read = results.reduce((s, r) => s + r.bytesRead, 0)
  return {
    tried: results.length,
    stored,
    failed: results.length - stored,
    refused,
    bytesRead: read,
    averageBytesRead: results.length ? Math.round(read / results.length) : 0,
    maxBytesRead: results.reduce((m, r) => Math.max(m, r.bytesRead), 0),
    results,
  }
}

async function main() {
  const fail = (msg) => {
    console.error(`REFUSED: ${msg}`)
    process.exit(1)
  }
  const projects = JSON.parse(readFileSync(new URL('../../config/supabase-projects.json', import.meta.url), 'utf8'))
  const ref = projects.staging?.ref
  if (!ref || !/^[a-z0-9]{20}$/.test(ref)) fail('no staging project in config/supabase-projects.json')
  const key = (process.env.SAMPLE_MEDIA_KEY ?? '').trim()
  if (key.length < 32) fail('SAMPLE_MEDIA_KEY is not set (at least 32 characters)')
  const limit = Number(arg('limit'))
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_RUN) fail(`--limit must be 1 to ${MAX_RUN}`)
  const out = arg('out')

  // Staging only: the one project in config/supabase-projects.json under staging.
  const base = `https://${ref}.supabase.co`
  const endpoint = `${base}/functions/v1/post-media/poster-backfill`
  const call = async (headers, body) => {
    const res = await fetch(endpoint, { method: 'POST', redirect: 'error', headers: { 'x-sample-media-key': key, ...headers }, body })
    return { status: res.status, body: await res.json().catch(() => ({})) }
  }
  const summary = await backfill({ call, origin: `${base}/storage/v1`, limit })
  if (out) writeFileSync(join(out, 'poster-backfill.json'), `${JSON.stringify(summary, null, 2)}\n`)
  console.log(`${summary.stored} of ${summary.tried} posters stored on staging; ${(summary.bytesRead / 1048576).toFixed(2)} MB read in all (${(summary.averageBytesRead / 1024).toFixed(0)} KB a video on average).`)
  if (summary.refused) fail(`${summary.refused}; ${summary.tried} tried before it`)
  if (summary.tried > 0 && summary.stored === 0) process.exit(1)
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop())) await main()
