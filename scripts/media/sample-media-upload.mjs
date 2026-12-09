// Stages a prepared, reviewed batch of sample creator images through the post-media Edge Function's
// /sample route (SP-ACT-001, 20270125000000). Staging makes nothing visible: the owner applies the batch
// afterwards with ops.sample_media_apply and the same manifest.
//
//   SAMPLE_MEDIA_KEY=... node scripts/media/sample-media-upload.mjs --target staging|members --batch <prepared dir>
//
// <prepared dir> is scripts/media/sample-media-prepare.mts output: manifest.json and upload/. Each file is
// sent as it went into the local encoder; the server runs the same code, so the sha256 it reports must equal
// the manifest's. The first difference stops the run. The project comes only from config/supabase-projects.json,
// and the key is sent only to that project's functions address, never printed.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const arg = (name) => {
  const i = process.argv.indexOf(`--${name}`)
  return i >= 0 ? process.argv[i + 1] : undefined
}
const fail = (msg) => {
  console.error(`REFUSED: ${msg}`)
  process.exit(1)
}

const projects = JSON.parse(readFileSync(new URL('../../config/supabase-projects.json', import.meta.url), 'utf8'))
const target = arg('target')
const ref = target === 'staging' ? projects.staging?.ref : target === 'members' ? projects.memberProduction?.ref : null
if (!ref || !/^[a-z0-9]{20}$/.test(ref)) fail('--target must be staging or members (config/supabase-projects.json)')
const key = (process.env.SAMPLE_MEDIA_KEY ?? '').trim()
if (key.length < 32) fail('SAMPLE_MEDIA_KEY is not set (at least 32 characters)')
const dir = arg('batch')
if (!dir) fail('--batch <prepared dir> is required')
const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'))
const files = (manifest.files ?? []).filter((f) => f.kind !== 'photo-feed')
if (!files.length) fail('the manifest lists no files')
for (const f of files) {
  if (!['avatar', 'cover', 'photo'].includes(f.kind) || !/^upload\/[a-z0-9_-]+\.jpg$/.test(f.upload ?? '') || !/^[0-9a-f]{64}$/.test(f.sha256 ?? '')) {
    fail(`manifest entry ${f.file} is not a prepared upload`)
  }
}

const endpoint = `https://${ref}.supabase.co/functions/v1/post-media/sample`
let staged = 0
let bytesIn = 0
let bytesStored = 0
for (const f of files) {
  const body = readFileSync(join(dir, f.upload))
  const res = await fetch(endpoint, {
    method: 'POST',
    redirect: 'error',
    headers: { 'Content-Type': 'image/jpeg', 'x-sample-media-key': key, 'x-sample-kind': f.kind, 'x-sample-target': f.kind === 'photo' ? f.key : f.owner },
    body,
  })
  const out = await res.json().catch(() => ({}))
  if (!res.ok) fail(`${f.file}: ${res.status} ${out.error ?? ''}${out.reason ? ` (${out.reason})` : ''}; ${staged} staged before it`)
  if (out.sha256 !== f.sha256) fail(`${f.file}: the server stored different bytes than were reviewed (sha256 ${out.sha256}); ${staged} staged before it`)
  staged += 1
  bytesIn += body.length
  bytesStored += (out.full_bytes ?? out.bytes ?? 0) + (out.feed_bytes ?? 0)
  console.log(`staged ${f.kind.padEnd(6)} ${(f.kind === 'photo' ? f.key : f.owner).padEnd(22)} ${String(out.full_bytes ?? out.bytes).padStart(7)} B${out.feed_bytes ? ` + feed ${out.feed_bytes} B` : ''}`)
}
console.log(`${staged} files staged on ${target} (batch ${manifest.batch}): ${(bytesIn / 1024).toFixed(0)} KB sent, ${(bytesStored / 1024).toFixed(0)} KB stored. Nothing is visible until the owner applies the batch.`)
