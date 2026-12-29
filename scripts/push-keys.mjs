#!/usr/bin/env node
// Makes the three secrets the phone notifications worker needs (docs/PUSH-NOTIFICATIONS.md). Run it on your own
// computer: it uses no network and writes nothing. The two private values are shown once, to paste into Supabase;
// never into the repository, GitHub, Vercel or a chat.
//   node scripts/push-keys.mjs
import { createECDH, randomBytes } from 'node:crypto'
import { fileURLToPath } from 'node:url'

export function pushKeys() {
  const ec = createECDH('prime256v1')
  ec.generateKeys()
  // A private value can come out shorter than 32 bytes; it is always written as 32.
  const d = Buffer.concat([Buffer.alloc(32), ec.getPrivateKey()]).subarray(-32)
  return { VAPID_PUBLIC_KEY: ec.getPublicKey('base64url'), VAPID_PRIVATE_KEY: d.toString('base64url'), PUSH_WORKER_KEY: randomBytes(32).toString('base64url') }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const k = pushKeys()
  console.log('Edge Function secrets for push-notifications (Supabase dashboard, Edge Functions, Secrets):')
  for (const [name, value] of Object.entries(k)) console.log(`  ${name}=${value}`)
  console.log('Also store PUSH_WORKER_KEY in Vault under the name push_worker_key.')
}
