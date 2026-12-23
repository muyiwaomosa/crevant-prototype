// SP-PRODUCT-007: the founder-authorised one-off poster run on member Production (docs/sp-product-007/PRODUCTION-POSTER-BACKFILL.md).
// GitHub required reviewers are off, so the workflow itself must stop at every point: these tests pin those stops.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { closedCheckCalls, confirmPhrase } from './media/members-poster-backfill.mjs'

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')
const W = '.github/workflows/members-poster-backfill.yml'
const steps = (w) => w.split(/\n      - /).slice(1)
const step = (w, name) => steps(w).find((s) => s.startsWith(`name: ${name}`) || s.includes(`\n        name: ${name}`)) ?? ''

test('owner only, main only, the members-production environment, count first; nothing waits for a reviewer', () => {
  const w = read(W)
  assert.match(w, /^on:\n  workflow_dispatch:/m, 'started by hand only')
  assert.equal((w.match(/if: github\.ref == 'refs\/heads\/main' && github\.actor == github\.repository_owner && github\.triggering_actor == github\.repository_owner/g) ?? []).length, 2, 'both jobs')
  assert.match(w, /environment: members-production/)
  assert.ok(!/refs\/heads\/staging|environment: staging|STAGING_|kpudeppgokpjhvaqrprn/.test(w), 'nothing staging in it')
  assert.match(w, /options: \[count, run, closed-check\]/)
  assert.match(w, /\[ "\$EXPECTED_COMMIT" = "\$RUN_COMMIT" \]/, 'the reviewed commit')
  assert.match(w, /run: scripts\/db\/verify-members-target\.sh/)
  assert.match(w, /run: scripts\/db\/verify-members-identity\.sh/)
  assert.match(w, /permissions:\n  contents: read/)
  assert.ok(!/db push|--include-all|apply/.test(w.replace(/^\s*#.*$/gm, '').replace(/name: .*$/gm, '')), 'no database change')
})

test('a run needs the exact phrase, a limit of 1 to 25 and the count the founder read; a changed count stops it before any poster', () => {
  const w = read(W)
  assert.match(w, /\[ "\$PHRASE" = "BACKFILL POSTERS ON brfdqkondnnzsguailcc" \] \|\| \{ echo "::error::run needs the phrase/)
  assert.match(w, /\[ "\$PHRASE" = "BACKFILL POSTERS ON \$ref" \]/, 'and again against config after checkout')
  assert.match(w, /\[ "\$LIMIT" -ge 1 \] && \[ "\$LIMIT" -le 25 \]/)
  assert.match(w, /\[\[ "\$EXPECTED_WITHOUT" =~ \^\[0-9\]\{1,5\}\$ \]\] && \[ "\$EXPECTED_WITHOUT" -ge 1 \]/)
  const before = step(w, 'Video poster counts before (read only)')
  assert.match(before, /if \[ "\$MODE" = run \] && \[ "\$without" != "\$EXPECTED_WITHOUT" \]; then/)
  const order = ['Verify the target is', 'The phrase names the member Production project', 'Verify the database identity marker', 'Video poster counts before', 'Add video posters', 'Video poster counts after']
  const at = order.map((n) => w.indexOf(`name: ${n}`))
  assert.ok(at.every((i, k) => i > 0 && (k === 0 || i > at[k - 1])), 'target, phrase, identity, counts, posters, counts')
  assert.match(step(w, 'Add video posters'), /^name: Add video posters \(the key only; no database URL\)\n        if: inputs\.mode == 'run'/)
})

test('the key and the database URL never share a step; the key is only the temporary environment secret', () => {
  const w = read(W)
  for (const s of steps(w)) assert.ok(!(s.includes('DATABASE_URL') && s.includes('PRODUCTION_POSTER_KEY: ')), 'never together')
  assert.deepEqual([...new Set([...w.matchAll(/secrets\.([A-Z_]+)/g)].map((m) => m[1]))].sort(),
    ['MEMBERS_DB_IDENTITY_MARKER', 'MEMBERS_POSTER_BACKFILL_KEY', 'MEMBERS_PRODUCTION_DATABASE_URL'])
  assert.match(w, /OUTSIDE_KEY: \$\{\{ secrets\.MEMBERS_POSTER_BACKFILL_KEY \}\}/, 'refused at repository or organization level')
})

test('after the posters: any change to a watched table, a lost poster or a lost video fails the run', () => {
  const after = step(read(W), 'Video poster counts after, and nothing else changed')
  assert.match(after, /if: always\(\) && inputs\.mode == 'run' && steps\.before\.outcome == 'success'/, 'checked even when the poster step failed')
  assert.match(after, /if \[ "\$fingerprint" != "\$\(cat "\$RUNNER_TEMP\/fingerprint-before\.txt"\)" \]; then/)
  assert.match(after, /\[ "\$with" -ge "\$with0" \] \|\|/)
  assert.match(after, /\[ "\$all" = "\$all0" \] \|\|/)
  assert.match(after, /\[ "\$fail" = 0 \] \|\| exit 1/)
})

test('closed-check: the GitHub key must be gone and the route must refuse every call without it', () => {
  const w = read(W)
  assert.match(step(w, 'The temporary key is gone from this environment'), /\[ -z "\$LEFT" \] \|\| \{ echo "::error::MEMBERS_POSTER_BACKFILL_KEY is still set/)
  assert.match(w, /run: node scripts\/media\/members-poster-backfill\.mjs --closed-check/)
  const calls = closedCheckCalls('brfdqkondnnzsguailcc')
  assert.equal(calls.length, 3)
  assert.ok(calls.some((c) => !('x-production-poster-key' in c.headers) && !('x-sample-media-key' in c.headers)), 'no key')
  assert.ok(calls.some((c) => 'x-sample-media-key' in c.headers && !('x-poster-backfill-confirm' in c.headers)), 'a Staging-style call')
  for (const c of calls) assert.equal(c.headers['x-poster-step'], 'list')
})

test('the script: member Production only, from the project file; the key goes in its own header with the phrase, never printed', () => {
  const src = read('scripts/media/members-poster-backfill.mjs')
  assert.match(src, /const ref = projects\.memberProduction\?\.ref/)
  assert.match(src, /if \(ref === projects\.staging\?\.ref\) fail/)
  assert.match(src, /'x-production-poster-key': key, 'x-poster-backfill-confirm': confirmPhrase\(ref\)/)
  assert.ok(!/console\.(log|error)\([^)]*\bkey\b/.test(src), 'the key is never logged')
  assert.equal(confirmPhrase('brfdqkondnnzsguailcc'), 'BACKFILL POSTERS ON brfdqkondnnzsguailcc')
})

test('the counts are read only, print aggregates only, and watch views, sessions, awards, points and money', () => {
  const sql = read('scripts/db/members-poster-counts.sql')
  assert.match(sql, /^begin transaction read only;$/m)
  assert.match(sql, /^rollback;$/m)
  assert.ok(!/insert\s+into|update\s+\w|delete\s+from|truncate|commit/i.test(sql.replace(/--.*$/gm, '')), 'nothing written')
  assert.match(sql, /n\.nspname = 'social' and c\.relname = 'post_views'/)
  assert.match(sql, /or n\.nspname = 'sim'/)
  for (const w of ['ledger', 'award', 'points', 'loyalty', 'qualification', 'video_session', 'reward', 'redemption', 'payout', 'payment', 'wallet', 'earning']) assert.ok(sql.includes(w), w)
  assert.match(sql, /md5\(string_agg\(t::text/, 'every row, not just a count')
})
