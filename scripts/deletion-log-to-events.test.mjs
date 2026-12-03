import { test } from 'node:test'
import assert from 'node:assert/strict'
import { eventsFromLog } from './db/recovery/deletion-log-to-events.mjs'

const line = (id, kind, change, t = '00000000-0000-4000-8000-000000000001') =>
  JSON.stringify({ fn: 'post-media', event: 'deletion_register', id, kind, target_id: t, change, occurred_at: '2026-11-26T12:00:00Z' })

test('reads raw log lines, a CSV export and a JSON export, de-duplicated and in order', () => {
  const raw = [line(2, 'post', 'deleted'), 'other output', line(1, 'account', 'deleted'), line(2, 'post', 'deleted')].join('\n')
  assert.deepEqual(eventsFromLog(raw).map((e) => e.id), [1, 2])
  const csv = `timestamp,event_message\n2026-11-26,"${line(3, 'comment', 'restored').replace(/"/g, '""')}"`
  assert.deepEqual(eventsFromLog(csv).map((e) => [e.id, e.kind, e.change]), [[3, 'comment', 'restored']])
  const json = JSON.stringify([{ event_message: line(4, 'post', 'deleted') }])
  assert.deepEqual(eventsFromLog(json).map((e) => e.id), [4])
})

test('ignores anything malformed or of another kind', () => {
  const text = [line(5, 'profile', 'deleted'), line(6, 'post', 'erased'), line(7, 'post', 'deleted', 'nope'), '{"fn":"post-media","event":"drain_failures"}'].join('\n')
  assert.deepEqual(eventsFromLog(text), [])
})

test('keeps member focus changes (20270104100000) for ops.reapply_focus_deletions, and no other change of that kind', () => {
  const text = [line(8, 'focus_areas', 'changed'), line(9, 'focus_areas', 'deleted'), line(10, 'account', 'changed')].join('\n')
  assert.deepEqual(eventsFromLog(text).map((e) => [e.id, e.kind, e.change]), [[8, 'focus_areas', 'changed']])
})

test('keeps withdrawn observed summary opt-ins (20270108000000) for ops.reapply_creator_signal_withdrawals, and no other change of that kind', () => {
  const text = [line(11, 'creator_signals', 'changed'), line(12, 'creator_signals', 'deleted')].join('\n')
  assert.deepEqual(eventsFromLog(text).map((e) => [e.id, e.kind, e.change]), [[11, 'creator_signals', 'changed']])
})

test('keeps behavioural Discover personalisation turned off (20270112000000) for ops.reapply_discover_settings_withdrawals, and no other change of that kind', () => {
  const text = [line(13, 'discover_settings', 'changed'), line(14, 'discover_settings', 'deleted')].join('\n')
  assert.deepEqual(eventsFromLog(text).map((e) => [e.id, e.kind, e.change]), [[13, 'discover_settings', 'changed']])
})
