// SP-MVP-EXT-001 stream B, FOUNDATIONS: static checks on the classification
// worker schedule (scripts/db/schedule-classification.sql). It is never run
// by a workflow; these checks keep its safety properties from drifting.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const sql = readFileSync(new URL('./db/schedule-classification.sql', import.meta.url), 'utf8');
const job = sql.slice(sql.indexOf('$job$'), sql.lastIndexOf('$job$'));

test('every run reads the switch before the key or any request', () => {
  const sw = job.indexOf("f.feature = 'content_classification'");
  const key = job.indexOf('vault.decrypted_secrets');
  assert.ok(sw > 0, 'the job reads content_classification');
  assert.ok(sw < key, 'switch before the key');
  assert.ok(sw < job.indexOf('extensions.http('), 'switch before the request');
  assert.match(job.slice(sw, key), /return;/);
});

test('the key comes from Vault and is never printed or written into the file', () => {
  assert.match(job, /vault\.decrypted_secrets s where s\.name = 'classify_worker_key'/);
  assert.doesNotMatch(sql, /raise (notice|exception)[^;]*,\s*k\s*;/i);
  assert.doesNotMatch(sql, /x-classify-worker-key', '/);
});

test('synchronous http only; pg_net refused', () => {
  assert.match(sql, /refused: pg_net is installed here/);
  assert.doesNotMatch(sql, /net\.http_post/);
  assert.match(job, /extensions\.http\(/);
});

test('apply and remove need confirmation phrases; check rolls back', () => {
  assert.match(sql, /'SCHEDULE THE CLASSIFICATION WORKER'/);
  assert.match(sql, /'UNSCHEDULE THE CLASSIFICATION WORKER'/);
  assert.match(sql, /\\else\s+rollback;/);
});

test('refused unless the classification queue is applied', () => {
  assert.match(sql, /to_regclass\('intel\.classification_jobs'\) is null/);
});

test('the worker address is staging or local only, never another project', () => {
  const text = readFileSync(new URL('../config/supabase-projects.json', import.meta.url), 'utf8');
  const refs = [...text.matchAll(/\b([a-z]{20})\b/g)].map((m) => m[1]).filter((r) => r !== 'kpudeppgokpjhvaqrprn');
  for (const ref of refs) assert.ok(!sql.includes(ref), `no other project ref (${ref})`);
  assert.ok(sql.includes('kpudeppgokpjhvaqrprn'), 'staging is the default target');
});

test('no workflow runs the schedule', () => {
  const dir = new URL('../.github/workflows/', import.meta.url);
  for (const f of readdirSync(dir)) {
    assert.ok(!readFileSync(new URL(f, dir), 'utf8').includes('schedule-classification'), f);
  }
});
