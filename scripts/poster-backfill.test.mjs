// SP-PRODUCT-007 posters for existing videos (20270130700000): the founder's Staging poster workflow and its script.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { test } from 'node:test'
import { backfill, frameArgs, MAX_LIST, MAX_RUN, nextBatch } from './media/poster-backfill.mjs'

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')
const ID = (n) => `aaaaaa${n}-0000-4000-8000-000000000000`
const hasFfmpeg = (() => {
  try {
    execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' })
    return true
  } catch {
    return false
  }
})()

test('the poster steps live in the registered sample media workflow: reserved names, no new input, guards unchanged, secrets kept apart', () => {
  const w = read('.github/workflows/staging-sample-media-upload.yml')
  assert.match(w, /^on:\n  workflow_dispatch:/m, 'started by hand only')
  // The same two inputs as the copy registered on main: no new input, so it starts from staging as it is.
  const inputs = w.slice(w.indexOf('    inputs:'), w.indexOf('\npermissions:'))
  assert.deepEqual([...inputs.matchAll(/^ {6}([a-z_]+):$/gm)].map((m) => m[1]), ['batch', 'confirm_project_ref'])
  assert.match(w, /if: github\.ref == 'refs\/heads\/staging' && github\.actor == github\.repository_owner && github\.triggering_actor == github\.repository_owner/)
  assert.match(w, /run: node scripts\/staging-release\.mjs gate/)
  assert.match(w, /run: scripts\/db\/verify-staging-target\.sh/)
  assert.match(w, /environment: staging/)
  assert.match(w, /EXPECTED_PROJECT_REF: kpudeppgokpjhvaqrprn/)
  assert.match(w, /permissions:\n  contents: read/)
  // The gate and the target check come before every poster step.
  const steps = w.slice(w.indexOf('    steps:'))
  assert.ok(steps.indexOf('staging-release.mjs gate') < steps.indexOf('Which poster step') && steps.indexOf('verify-staging-target.sh') < steps.indexOf('Which poster step'))
  // A batch is staged only for a name that is not reserved; the poster steps only for the reserved names.
  assert.match(w, /- name: Stage the batch\n        if: \$\{\{ !startsWith\(inputs\.batch, 'posters-'\) \}\}/)
  assert.match(w, /\[\[ "\$BATCH" =~ \^posters-run-\(\[0-9\]\{1,2\}\)\$ \]\] && \[ "\$\{BASH_REMATCH\[1\]\}" -ge 1 \] && \[ "\$\{BASH_REMATCH\[1\]\}" -le 25 \]/)
  // Only secrets that already exist, and never the database URL and the key in the same step.
  assert.deepEqual([...new Set([...w.matchAll(/secrets\.([A-Z_]+)/g)].map((m) => m[1]))].sort(), ['STAGING_DATABASE_URL', 'STAGING_SAMPLE_MEDIA_KEY'])
  for (const step of steps.split(/\n      - /)) {
    assert.ok(!(step.includes('STAGING_DATABASE_URL') && step.includes('SAMPLE_MEDIA_KEY')), 'the database URL and the key never share a step')
  }
  assert.ok(!/PRODUCTION|MEMBERS_|brfdqkondnnzsguailcc|hmrliwoychnqrbbydorg/.test(w), 'no Production secret or project')
  assert.match(w, /if \[ "\$views" != "\$VIEWS_BEFORE" \]; then\n            echo "::error::view or award counts moved/)
  assert.ok(!existsSync(new URL('../.github/workflows/staging-poster-backfill.yml', import.meta.url)), 'no separate workflow (it could not start until on main)')
})

test('the counts are read only and print aggregates only', () => {
  const sql = read('scripts/db/staging-poster-counts.sql')
  assert.match(sql, /^begin transaction read only;$/m)
  assert.match(sql, /^rollback;$/m)
  assert.ok(!/insert\s+into|update\s+\w|delete\s+from|truncate|commit/i.test(sql.replace(/--.*$/gm, '')), 'nothing written')
  for (const t of ['social.post_views', 'sim.video_sessions', 'sim.qualifications', 'sim.points_ledger', 'sim.loyalty_ledger']) assert.ok(sql.includes(t), t)
})

test('the script: staging only, from the project file; the key goes only to the staging functions address and is never printed', () => {
  const src = read('scripts/media/poster-backfill.mjs')
  assert.match(src, /const ref = projects\.staging\?\.ref/)
  assert.ok(!/memberProduction|production\b|--target/.test(src), 'no other project can be chosen')
  assert.match(src, /const endpoint = `\$\{base\}\/functions\/v1\/post-media\/poster-backfill`/)
  assert.ok(!/console\.(log|error)\([^)]*\bkey\b/.test(src), 'the key is never logged')
  assert.ok(!/console\.(log|error)\([^)]*\b(src|target|path)\b/.test(src), 'no link or path is logged')
  assert.equal(MAX_RUN, 25)
  assert.equal(MAX_LIST, 10)
})

test('one representative frame, a second in, at most 1280 px wide, no audio; nothing is played', () => {
  const a = frameArgs('in.mp4', 'out.jpg', 1)
  assert.deepEqual(a.slice(a.indexOf('-ss'), a.indexOf('-ss') + 4), ['-ss', '1', '-i', 'in.mp4'])
  assert.ok(a.includes('-an') && a.includes("thumbnail=30,scale='min(1280,iw)':-2"))
  assert.deepEqual(a.slice(a.indexOf('-frames:v'), a.indexOf('-frames:v') + 2), ['-frames:v', '1'])
})

test('the next batch: listed order, never one tried before, only signed post-video links, at most the room left', () => {
  const v = (n, src = `/object/sign/post-videos/u/${ID(n)}.mp4?token=t`) => ({ uploadId: ID(n), src })
  assert.deepEqual(nextBatch([v('01'), v('02'), v('03')], new Set([ID('01')]), 5).map((x) => x.uploadId), [ID('02'), ID('03')])
  assert.deepEqual(nextBatch([v('01'), v('02'), v('03')], new Set(), 2).map((x) => x.uploadId), [ID('01'), ID('02')])
  assert.deepEqual(nextBatch([v('01', 'https://elsewhere/x.mp4'), { uploadId: 'nope', src: v('02').src }], new Set(), 5), [])
})

test('end to end with ffmpeg: frames read by range from a moov-at-end video, stored once, a failing video skipped, reads counted', { skip: !hasFfmpeg && 'ffmpeg is not installed' }, async () => {
  const video = readFileSync(new URL('../e2e/fixtures/video/h264-1080p-2s-moov-at-end.mp4', import.meta.url))
  let served = 0
  const storage = createServer((req, res) => {
    if (!req.url.startsWith('/object/sign/post-videos/')) {
      res.writeHead(404).end()
      return
    }
    if (req.url.includes(ID('02'))) {
      res.writeHead(200, { 'content-type': 'video/mp4' }).end(Buffer.from('not a video'))
      return
    }
    const m = /bytes=(\d+)-(\d*)/.exec(req.headers.range ?? '')
    const start = m ? Number(m[1]) : 0
    const end = m && m[2] ? Math.min(Number(m[2]), video.length - 1) : video.length - 1
    const part = video.subarray(start, end + 1)
    served += part.length
    res.writeHead(m ? 206 : 200, { 'content-type': 'video/mp4', 'accept-ranges': 'bytes', 'content-length': part.length,
      ...(m ? { 'content-range': `bytes ${start}-${end}/${video.length}` } : {}) })
    res.end(part)
  })
  await new Promise((r) => storage.listen(0, '127.0.0.1', r))
  const origin = `http://127.0.0.1:${storage.address().port}`
  const posters = new Map()
  const calls = []
  const call = async (headers, body) => {
    calls.push(headers['x-poster-step'])
    if (headers['x-poster-step'] === 'list') {
      const videos = [ID('01'), ID('02'), ID('03')].filter((id) => !posters.has(id)).map((id) => ({ uploadId: id, src: `/object/sign/post-videos/u/${id}.mp4?token=t` }))
      return { status: 200, body: { videos: videos.slice(0, Number(headers['x-poster-limit'])) } }
    }
    const jpeg = Buffer.from(body)
    assert.equal(jpeg[0], 0xff)
    assert.equal(jpeg[1], 0xd8)
    if (posters.has(headers['x-upload-id'])) return { status: 400, body: { error: 'not_found' } }
    posters.set(headers['x-upload-id'], jpeg.length)
    return { status: 200, body: { ok: true, bytes: Math.min(jpeg.length, 200000) } }
  }
  try {
    const s = await backfill({ call, origin, limit: 5, log: () => {} })
    assert.equal(s.stored, 2)
    assert.equal(s.failed, 1)
    assert.equal(s.results.find((r) => r.id === ID('02').slice(0, 8)).outcome, 'no_frame')
    assert.deepEqual([...posters.keys()].sort(), [ID('01'), ID('03')])
    assert.ok(s.bytesRead > 0 && s.bytesRead === served + s.results.find((r) => r.outcome === 'no_frame').bytesRead, 'every byte read is counted')
    // Run again: nothing left but the failing one, which is not retried; no poster is replaced.
    const again = await backfill({ call, origin, limit: 5, log: () => {} })
    assert.equal(again.stored, 0)
    assert.equal(again.tried, 1)
    assert.equal(posters.size, 2)
  } finally {
    await new Promise((r) => storage.close(r))
  }
  assert.ok(statSync(new URL('../e2e/fixtures/video/h264-1080p-2s-moov-at-end.mp4', import.meta.url)).size > 0)
})
