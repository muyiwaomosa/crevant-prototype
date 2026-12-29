// Checks the homepage pictures (src/public/landing/media.ts) against what a
// folder holds or what a project's public site-media bucket serves, file by
// file: present, the approved size in bytes and the approved SHA-256. The
// pictures are never committed to this repository; this is how anyone can
// confirm the bucket serves exactly the approved files.
//
//   node scripts/check-site-media.mjs --dir <folder>          before uploading
//   node scripts/check-site-media.mjs https://<ref>.supabase.co  after uploading
//
// Read-only: it only reads files or makes public GET requests.
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const REGISTER = new URL('../src/public/landing/media.ts', import.meta.url)

/** The register of files (name, bytes, sha256) from media.ts. */
export function readRegister(source = readFileSync(REGISTER, 'utf8')) {
  const version = /SITE_MEDIA_VERSION = '([a-z0-9]+)'/.exec(source)?.[1]
  const files = [...source.matchAll(/'([a-z0-9-]+\.webp)': \{ width: (\d+), height: (\d+), bytes: (\d+), sha256: '([0-9a-f]{64})' \}/g)].map((m) => ({
    name: m[1],
    width: Number(m[2]),
    height: Number(m[3]),
    bytes: Number(m[4]),
    sha256: m[5],
  }))
  if (!version || !files.length) throw new Error('could not read the site-media register from media.ts')
  return { version, files }
}

/** Problems with one file's contents; empty means it matches the register. */
export function checkFile(entry, buf) {
  if (!buf) return [`${entry.name}: missing`]
  const problems = []
  if (buf.length !== entry.bytes) problems.push(`${entry.name}: ${buf.length} bytes, expected ${entry.bytes}`)
  const sha = createHash('sha256').update(buf).digest('hex')
  if (sha !== entry.sha256) problems.push(`${entry.name}: SHA-256 ${sha.slice(0, 12)}…, expected ${entry.sha256.slice(0, 12)}…`)
  return problems
}

/** The public address of one file in a project's bucket. */
export function bucketUrl(project, version, name) {
  if (!/^https:\/\/[a-z0-9]{20}\.supabase\.co$/.test(project)) throw new Error(`not a Supabase project address: ${project}`)
  return `${project}/storage/v1/object/public/site-media/${version}/${name}`
}

async function main(args) {
  const { version, files } = readRegister()
  const problems = []
  if (args[0] === '--dir' && args[1]) {
    for (const f of files) {
      let buf = null
      try {
        buf = readFileSync(join(args[1], f.name))
      } catch {}
      problems.push(...checkFile(f, buf))
    }
  } else if (args[0]) {
    const project = args[0].replace(/\/$/, '')
    for (const f of files) {
      const res = await fetch(bucketUrl(project, version, f.name))
      if (!res.ok) {
        problems.push(`${f.name}: HTTP ${res.status}`)
        continue
      }
      const type = res.headers.get('content-type') || ''
      if (!type.startsWith('image/webp')) problems.push(`${f.name}: served as ${type || 'no type'}, expected image/webp`)
      problems.push(...checkFile(f, Buffer.from(await res.arrayBuffer())))
    }
  } else {
    console.error('usage: node scripts/check-site-media.mjs --dir <folder> | https://<ref>.supabase.co')
    return 2
  }
  for (const p of problems) console.error(`✗ ${p}`)
  console.log(problems.length ? `${problems.length} problem(s) in ${files.length} files` : `✓ all ${files.length} site-media/${version} files match the register`)
  return problems.length ? 1 : 0
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exitCode = await main(process.argv.slice(2))
