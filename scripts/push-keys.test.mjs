import test from 'node:test'
import assert from 'node:assert/strict'
import { webcrypto } from 'node:crypto'
import { pushKeys } from './push-keys.mjs'

test('push-keys: a fresh, matching key pair in the form browsers and the worker read, and a long worker key', async () => {
  const k = pushKeys()
  assert.match(k.VAPID_PUBLIC_KEY, /^B[A-Za-z0-9_-]{86}$/)
  assert.match(k.VAPID_PRIVATE_KEY, /^[A-Za-z0-9_-]{43}$/)
  assert.ok(k.PUSH_WORKER_KEY.length >= 32)
  assert.notEqual(pushKeys().VAPID_PUBLIC_KEY, k.VAPID_PUBLIC_KEY)
  const raw = Buffer.from(k.VAPID_PUBLIC_KEY, 'base64url')
  const alg = { name: 'ECDSA', namedCurve: 'P-256' }
  const key = await webcrypto.subtle.importKey('jwk', { kty: 'EC', crv: 'P-256', x: raw.subarray(1, 33).toString('base64url'), y: raw.subarray(33).toString('base64url'), d: k.VAPID_PRIVATE_KEY }, alg, false, ['sign'])
  const h = { name: 'ECDSA', hash: 'SHA-256' }
  const pub = await webcrypto.subtle.importKey('raw', raw, alg, false, ['verify'])
  assert.ok(await webcrypto.subtle.verify(h, pub, await webcrypto.subtle.sign(h, key, Buffer.from('x')), Buffer.from('x')))
})
