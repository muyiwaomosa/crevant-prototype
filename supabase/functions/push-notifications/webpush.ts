// Web Push with WebCrypto only, no dependency: the message encryption of RFC 8291 (aes128gcm, RFC 8188) and the
// sender's identification of RFC 8292 (VAPID, ES256). The push service (Google, Apple, Mozilla, Microsoft) carries the
// message but cannot read it: only the member's own browser holds the key it is encrypted to.
// webpush.test.ts checks the encryption against the RFC's published example.

/** The browser's subscription, as the database keeps it. */
export interface Target { endpoint: string; p256dh: string; auth: string }
export interface Vapid { publicKey: string; key: CryptoKey }

type Bytes = Uint8Array<ArrayBuffer>
const utf8 = (s: string): Bytes => new TextEncoder().encode(s) as Bytes
const P256 = { name: 'ECDH', namedCurve: 'P-256' }

export function fromBase64Url(s: string): Bytes {
  if (!/^[A-Za-z0-9_-]*$/.test(s)) throw new Error('not base64url')
  const raw = atob(s.replace(/-/g, '+').replace(/_/g, '/'))
  return Uint8Array.from(raw, (c) => c.charCodeAt(0))
}
export function toBase64Url(b: Uint8Array): string {
  let s = ''
  for (const x of b) s += String.fromCharCode(x)
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}
function join(...parts: Uint8Array[]): Bytes {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of parts) {
    out.set(p, at)
    at += p.length
  }
  return out
}

/** The addresses a message may be sent to: the browsers' own push services (the same list as ops.push_endpoint_ok). */
export function pushEndpointOk(endpoint: string): boolean {
  let u: URL
  try {
    u = new URL(endpoint)
  } catch {
    return false
  }
  return endpoint.length <= 1000 && u.protocol === 'https:' && u.port === '' && u.username === '' && u.password === ''
    && (u.hostname === 'fcm.googleapis.com' || u.hostname === 'updates.push.services.mozilla.com'
      || /^([a-z0-9-]+\.)*push\.apple\.com$/.test(u.hostname) || /^([a-z0-9-]+\.)+notify\.windows\.com$/.test(u.hostname))
}

async function hkdf(salt: Bytes, secret: Bytes, info: Bytes, length: number): Promise<Bytes> {
  const key = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveBits'])
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, length * 8))
}

/** The encrypted body for one browser. `own` and `salt` are fresh for every message; tests pass the RFC's. */
export async function encrypt(text: string, to: Pick<Target, 'p256dh' | 'auth'>, own?: CryptoKeyPair, salt: Bytes = crypto.getRandomValues(new Uint8Array(16))): Promise<Bytes> {
  const pair = own ?? ((await crypto.subtle.generateKey(P256, true, ['deriveBits'])) as CryptoKeyPair)
  const theirs = fromBase64Url(to.p256dh)
  const auth = fromBase64Url(to.auth)
  if (theirs.length !== 65 || auth.length !== 16) throw new Error('bad subscription')
  const mine = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey))
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: await crypto.subtle.importKey('raw', theirs, P256, false, []) }, pair.privateKey, 256))
  const secret = await hkdf(auth, shared, join(utf8('WebPush: info\0'), theirs, mine), 32)
  const key = await crypto.subtle.importKey('raw', await hkdf(salt, secret, utf8('Content-Encoding: aes128gcm\0'), 16), 'AES-GCM', false, ['encrypt'])
  const iv = await hkdf(salt, secret, utf8('Content-Encoding: nonce\0'), 12)
  // One record: the text, then 2, the mark of the last record.
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, join(utf8(text), new Uint8Array([2]))))
  return join(salt, new Uint8Array([0, 0, 16, 0, mine.length]), mine, sealed)
}

/** The sender's key pair, checked to belong together; throws when it does not. Both parts base64url, the usual form. */
export async function vapidKeys(publicKey: string, privateKey: string): Promise<Vapid> {
  const raw = fromBase64Url(publicKey)
  if (raw.length !== 65 || raw[0] !== 4 || fromBase64Url(privateKey).length !== 32) throw new Error('bad key pair')
  const alg = { name: 'ECDSA', namedCurve: 'P-256' }
  const key = await crypto.subtle.importKey('jwk', { kty: 'EC', crv: 'P-256', x: toBase64Url(raw.slice(1, 33)), y: toBase64Url(raw.slice(33)), d: privateKey }, alg, false, ['sign'])
  const probe = utf8('probe')
  const sign = { name: 'ECDSA', hash: 'SHA-256' }
  const ok = await crypto.subtle.verify(sign, await crypto.subtle.importKey('raw', raw, alg, false, ['verify']), await crypto.subtle.sign(sign, key, probe), probe)
  if (!ok) throw new Error('bad key pair')
  return { publicKey, key }
}

/** The Authorization header for one push service: who sends this, for the next 12 hours, signed. */
export async function vapidHeader(vapid: Vapid, endpoint: string, subject: string, nowMs: number): Promise<string> {
  const part = (o: object) => toBase64Url(utf8(JSON.stringify(o)))
  const claim = `${part({ typ: 'JWT', alg: 'ES256' })}.${part({ aud: new URL(endpoint).origin, exp: Math.floor(nowMs / 1000) + 12 * 3600, sub: subject })}`
  const sig = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, vapid.key, utf8(claim)))
  return `vapid t=${claim}.${toBase64Url(sig)}, k=${vapid.publicKey}`
}
