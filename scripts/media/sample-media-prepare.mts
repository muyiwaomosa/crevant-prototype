// Prepares generated sample creator images for upload, using the SAME server code that
// processes member uploads (supabase/functions/avatar/image.ts and post-media/image.ts),
// so every file is proven to pass the server's checks before it leaves this machine.
//
//   node --experimental-transform-types scripts/media/sample-media-prepare.mts \
//     --spec docs/sp-act-001/media/test-batch.json --in <generated dir> --out <prepared dir>
//
// <generated dir> holds one original per asset, any common format and size (PNG, JPEG or WebP, from any
// generator, ChatGPT included; the file name without its extension is what counts):
//   avatar-<username>.<ext>, cover-<username>.<ext>, <post key>.<ext>
// Output: avatar-<username>.jpg (512 x 512), cover-<username>.jpg (1500 x 600),
// <key>.jpg (full, at most 1600 px) and <key>-feed.jpg (at most 800 px), each exactly as the
// server would store it (metadata stripped by a fresh encode), plus manifest.json (sizes and
// sha256) and contact-sheet.jpg for review. upload/ holds each file exactly as it goes into the
// server's encoder: scripts/media/sample-media-upload.mjs sends those, and the server, running the
// same code, must store bytes whose sha256 match the manifest. Local files only; nothing is uploaded.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { AVATAR, COVER, reencode } from '../../supabase/functions/post-media/identity.ts'
import { makeVariants } from '../../supabase/functions/post-media/image.ts'

const arg = (name: string) => {
  const i = process.argv.indexOf(`--${name}`)
  if (i < 0 || !process.argv[i + 1]) throw new Error(`--${name} is required`)
  return process.argv[i + 1]
}
const spec = JSON.parse(readFileSync(arg('spec'), 'utf8'))
const inDir = arg('in')
const outDir = arg('out')
mkdirSync(join(outDir, 'upload'), { recursive: true })
// What the server receives: the encoder's input, saved as sent.
const keep = (file: string, bytes: Uint8Array) => {
  writeFileSync(join(outDir, 'upload', file), bytes)
  return bytes
}

const original = (base: string) => {
  const f = readdirSync(inDir).find((n) => n.replace(/\.[a-z0-9]+$/i, '') === base)
  if (!f) throw new Error(`missing original for ${base} in ${inDir}`)
  return join(inDir, f)
}
// ImageMagick: orientation applied, metadata stripped, cropped/resized, high-quality JPEG input for the server code.
const magick = (src: string, geometry: string[]) =>
  new Uint8Array(execFileSync('convert', [src, '-auto-orient', '-strip', '-colorspace', 'sRGB', ...geometry, '-quality', '92', 'jpg:-'], { maxBuffer: 64 << 20 }))
const fill = (w: number, h: number, gravity = 'center') => ['-resize', `${w}x${h}^`, '-gravity', gravity, '-extent', `${w}x${h}`]
const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex')

type Entry = { file: string; upload?: string; kind: 'avatar' | 'cover' | 'photo' | 'photo-feed'; owner: string; key?: string; width: number; height: number; bytes: number; sha256: string; description?: string }
const manifest: Entry[] = []
const put = (file: string, bytes: Uint8Array, e: Omit<Entry, 'file' | 'bytes' | 'sha256'>) => {
  writeFileSync(join(outDir, file), bytes)
  manifest.push({ file, bytes: bytes.length, sha256: sha(bytes), ...e })
}

for (const c of spec.creators) {
  // A creator whose picture and cover came in an earlier batch is listed with "identity": false and photos only.
  if (c.identity !== false) {
  // Faces sit in the upper middle of a portrait: keep the top when trimming to a square.
  put(`avatar-${c.username}.jpg`, reencode(keep(`avatar-${c.username}.jpg`, magick(original(`avatar-${c.username}`), fill(AVATAR.width, AVATAR.height, 'north'))), AVATAR),
    { upload: `upload/avatar-${c.username}.jpg`, kind: 'avatar', owner: c.username, width: AVATAR.width, height: AVATAR.height })
  put(`cover-${c.username}.jpg`, reencode(keep(`cover-${c.username}.jpg`, magick(original(`cover-${c.username}`), fill(COVER.width, COVER.height))), COVER),
    { upload: `upload/cover-${c.username}.jpg`, kind: 'cover', owner: c.username, width: COVER.width, height: COVER.height })
  }
  for (const p of c.posts) {
    // At most 1600 px on the long edge and 2.6 megapixels (the server's decode limit), never enlarged.
    let input = magick(original(p.key), ['-resize', '1600x1600>', '-resize', '2560000@>'])
    for (const q of [88, 80, 70]) {
      if (input.length <= 1_500_000) break
      input = new Uint8Array(execFileSync('convert', ['jpg:-', '-quality', String(q), 'jpg:-'], { input, maxBuffer: 64 << 20 }))
    }
    const v = makeVariants(keep(`${p.key}.jpg`, input))
    put(`${p.key}.jpg`, v.full, { upload: `upload/${p.key}.jpg`, kind: 'photo', owner: c.username, key: p.key, width: v.width, height: v.height, description: p.description })
    put(`${p.key}-feed.jpg`, v.feed, { kind: 'photo-feed', owner: c.username, key: p.key, width: Math.round(v.width * Math.min(1, 800 / Math.max(v.width, v.height))), height: Math.round(v.height * Math.min(1, 800 / Math.max(v.width, v.height))) })
  }
}
writeFileSync(join(outDir, 'manifest.json'), JSON.stringify({ batch: spec.batch, prepared_at: new Date().toISOString(), files: manifest }, null, 2) + '\n')
// The owner's apply step for this batch (SQL Editor of the project the batch was staged on): the reviewed
// files only, each with its sha256; ops.sample_media_apply refuses everything unless every file matches.
const applyFiles = manifest.filter((e) => e.kind !== 'photo-feed').map(({ kind, owner, key, sha256, description }) => ({ kind, owner, key, sha256, description }))
const applyJson = JSON.stringify({ batch: spec.batch, files: applyFiles })
const DQ = '$' + 'batch' + '$'
if (applyJson.includes(DQ)) throw new Error('the manifest cannot contain the quoting tag')
writeFileSync(join(outDir, 'apply.sql'), [
  `-- SP-ACT-001 sample media: applies batch ${spec.batch} (${applyFiles.length} reviewed files) after it is staged.`,
  '-- Founder, SQL Editor. All or nothing: every staged file must match its sha256 below. Running it again changes nothing.',
  'begin;',
  `select ops.sample_media_apply('founder', ${DQ}${applyJson}${DQ}::jsonb,`,
  `  'SP-ACT-001 sample media batch ${spec.batch}: founder reviewed the contact sheet') as applied;`,
  'commit;',
  '-- Expected: one row with the counts of pictures, covers, queued photos and published photos applied.',
  '',
].join('\n'))

const sum = (k: Entry['kind']) => manifest.filter((e) => e.kind === k)
for (const k of ['avatar', 'cover', 'photo', 'photo-feed'] as const) {
  const xs = sum(k).map((e) => e.bytes)
  if (xs.length) console.log(`${k.padEnd(10)} ${xs.length} files, average ${(xs.reduce((a, b) => a + b, 0) / xs.length / 1024).toFixed(0)} KB, largest ${(Math.max(...xs) / 1024).toFixed(0)} KB`)
}
// Contact sheet for review: every stored file except the feed copies, labelled.
const sheet = manifest.filter((e) => e.kind !== 'photo-feed').map((e) => join(outDir, e.file))
if (existsSync('/usr/bin/montage') && sheet.length) {
  execFileSync('montage', ['-label', '%t', ...sheet, '-geometry', '360x240>+8+8', '-tile', '6x', '-background', '#FBF7F0', join(outDir, 'contact-sheet.jpg')])
  console.log(`contact sheet: ${join(outDir, 'contact-sheet.jpg')}`)
}
