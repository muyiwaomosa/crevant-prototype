import { describe, expect, it } from 'vitest'
import { encrypt, fromBase64Url, pushEndpointOk, toBase64Url, vapidHeader, vapidKeys } from './webpush.ts'

const P256 = { name: 'ECDH', namedCurve: 'P-256' }
async function pair(publicKey: string, d: string): Promise<CryptoKeyPair> {
  const raw = fromBase64Url(publicKey)
  const jwk = { kty: 'EC', crv: 'P-256', x: toBase64Url(raw.slice(1, 33)), y: toBase64Url(raw.slice(33)) }
  return { publicKey: await crypto.subtle.importKey('raw', raw, P256, true, []), privateKey: await crypto.subtle.importKey('jwk', { ...jwk, d }, P256, true, ['deriveBits']) }
}

// RFC 8291, appendix A.
const RFC = {
  text: 'When I grow up, I want to be a watermelon',
  sender: ['BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8', 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw'] as const,
  p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
  auth: 'BTBZMqHH6r4Tts7J_aSIgg',
  salt: 'DGv6ra1nlYgDCS1FRnbzlw',
  body: 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN',
}

describe('the encryption', () => {
  it("gives exactly the published example's message", async () => {
    const out = await encrypt(RFC.text, RFC, await pair(...RFC.sender), fromBase64Url(RFC.salt))
    expect(toBase64Url(out)).toBe(RFC.body)
  })
  it('is different every time, and refuses keys of the wrong size', async () => {
    const [a, b] = await Promise.all([encrypt('hello', RFC), encrypt('hello', RFC)])
    expect(toBase64Url(a)).not.toBe(toBase64Url(b))
    await expect(encrypt('hello', { ...RFC, auth: 'AAAA' })).rejects.toThrow('bad subscription')
  })
})

describe('the sender', () => {
  it('signs for one push service, for 12 hours, and the signature checks out', async () => {
    const vapid = await vapidKeys(...RFC.sender)
    const h = await vapidHeader(vapid, 'https://web.push.apple.com/abc', 'https://app.splitpost.ca', 1_800_000_000_000)
    const m = /^vapid t=([^.]+)\.([^.]+)\.([^,]+), k=(.+)$/.exec(h)!
    const dec = (s: string) => JSON.parse(new TextDecoder().decode(fromBase64Url(s))) as Record<string, unknown>
    expect(dec(m[1])).toEqual({ typ: 'JWT', alg: 'ES256' })
    expect(dec(m[2])).toEqual({ aud: 'https://web.push.apple.com', exp: 1_800_000_000 + 43_200, sub: 'https://app.splitpost.ca' })
    expect(m[4]).toBe(RFC.sender[0])
    const key = await crypto.subtle.importKey('raw', fromBase64Url(m[4]), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify'])
    expect(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, fromBase64Url(m[3]), new TextEncoder().encode(`${m[1]}.${m[2]}`))).toBe(true)
  })
  it('refuses a pair that does not belong together, or is missing', async () => {
    await expect(vapidKeys(RFC.p256dh, RFC.sender[1])).rejects.toThrow()
    await expect(vapidKeys('', '')).rejects.toThrow()
  })
})

describe('where a message may go', () => {
  it.each(['https://fcm.googleapis.com/fcm/send/a:b', 'https://web.push.apple.com/Q', 'https://updates.push.services.mozilla.com/wpush/v2/g', 'https://wns2-by3p.notify.windows.com/w/?token=x'])('%s', (u) => expect(pushEndpointOk(u)).toBe(true))
  it.each(['http://fcm.googleapis.com/x', 'https://fcm.googleapis.com.evil.test/x', 'https://xpush.apple.com/x', 'https://user@fcm.googleapis.com/x', 'https://fcm.googleapis.com:8443/x', 'https://127.0.0.1/x', 'nonsense'])('not %s', (u) => expect(pushEndpointOk(u)).toBe(false))
})
