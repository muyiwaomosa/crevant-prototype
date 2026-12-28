#!/usr/bin/env node
// The permanent policy safeguard's CI check (SP-ACT-001 R1.9, founder decision
// D13; incident of December 5, 2026: docs/sp-ux-003/PRODUCTION-ACCEPTANCE.md,
// section 4).
//
// The member app offers, for each member document, exactly the version the
// database requires: its current text (docs/policies/interim-1.0/<FILE>.md) or
// an earlier published one kept in docs/policies/interim-1.0/archive
// (<FILE>-<version>.md), loaded only when needed (src/public/policies/served.ts).
// It can only offer a version whose text it carries. This check fails when a
// version that can be required has no text in the bundle:
//
//   1. Every version a migration can require: a call to
//      ops.set_policy_requirements, or a row inserted into
//      ops.policy_requirements, with literal versions, in supabase/migrations.
//   2. Every version member Production requires now, as recorded in
//      config/member-production-policies.json (updated in the PR that records
//      a set_policy_requirements run there, like appliedThrough). So a
//      published text can't be replaced or removed while it is still
//      required: archive it in the same PR (docs/policies/PUBLISHING.md).
//
// And that what the bundle carries is sound: the app's own file lists match
// registry.ts and the archive folder; every archived file is publishable and
// its header states the version its name says; no file names an unknown
// document.
//
// Staging review versions (1.5-review; scripts/policy-review.mjs) are never
// published versions, so: a current text or an archived one may never state
// one; review texts live only in docs/policies/interim-1.0/review (bundled only
// in a Staging build), each publishable and stating the version its name says;
// and member Production (the record) or a migration may never require one,
// because no Production build carries a review text to offer. They are never
// counted as carried for steps 1 and 2 above.
//
// Usage: node scripts/check-policy-versions.mjs        (exit 1 on any problem)
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { POLICY_REVIEW_DIR, isReviewVersion } from './policy-review.mjs'

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
export const REGISTRY = 'src/public/policies/registry.ts'
export const APPROVED = 'src/public/policies/approved.ts'
export const SERVED = 'src/public/policies/served.ts'
export const REQUIRED_RECORD = 'config/member-production-policies.json'
export const DOCUMENT_KEYS = ['terms', 'privacy', 'standards', 'rewards']

// The same rules as src/public/policies/registry.ts (policyHeader, PUBLISHABLE_VERSION, UNFILLED_PLACEHOLDERS);
// src/public/policies/served.test.tsx checks this script reads the bundle the way the app does.
export const PUBLISHABLE_VERSION = /^[1-9][0-9]{0,3}\.[0-9]{1,4}(-[a-z0-9]{1,16})?$/
const PLACEHOLDERS = [
  /\[(Legal entity name|Registered address|Privacy contact email|Support contact email|Effective date|Processing locations)\]/i,
  /\[(parameter|Retention period):/i,
  /FOUNDER TO CONFIRM/i,
  /\[to be set on publication\]/i,
]
export function headerVersion(text) {
  const v = /^[*_]*Version[*_]*:?[*_]*\s*([0-9][0-9A-Za-z.-]*)\s*(\(([^)]*)\))?/im.exec(text)
  if (!v || !PUBLISHABLE_VERSION.test(v[1]) || /draft/i.test(v[3] ?? '')) return null
  const d = /Effective date[*_]*:?[*_]*\s*([^|\n]+)/i.exec(text)
  if (!d || !d[1].trim().replace(/[*_]+$/, '').trim()) return null
  if (PLACEHOLDERS.some((re) => re.test(text))) return null
  return v[1]
}

/** The documents and their current files, from registry.ts. */
export function documents(root = ROOT) {
  const src = readFileSync(join(root, REGISTRY), 'utf8')
  return [...src.matchAll(/\{\s*key:\s*'([a-z]+)',[^}]*?file:\s*'([^']+)'\s*\}/g)].map((m) => ({ key: m[1], file: m[2] }))
}

/** The folders served.ts globs (import.meta.glob('/<folder>/*.md', ...)), in order. */
function globbedDirs(root) {
  const src = readFileSync(join(root, SERVED), 'utf8')
  return [...src.matchAll(/import\.meta\.glob\(\s*'\/([^'*]+)\/\*\.md'/g)].map((m) => m[1])
}

/** The folder the app bundles earlier texts from: the glob in served.ts that isn't the review folder. */
export function archiveDir(root = ROOT) {
  return globbedDirs(root).find((d) => d !== POLICY_REVIEW_DIR) ?? null
}

/** The folder of Staging review texts (only a Staging build bundles it: vite.config.ts, scripts/policy-review.mjs). */
export function reviewDir() {
  return POLICY_REVIEW_DIR
}

/** What the app bundles: for each document, version -> file, and any problem found on the way. */
export function bundled(root = ROOT) {
  const problems = []
  const docs = documents(root)
  const versions = Object.fromEntries(docs.map((d) => [d.key, {}]))
  if (docs.map((d) => d.key).join() !== DOCUMENT_KEYS.join()) problems.push(`${REGISTRY}: expected the documents ${DOCUMENT_KEYS.join(', ')}, found ${docs.map((d) => d.key).join(', ') || 'none'}`)
  const approved = readFileSync(join(root, APPROVED), 'utf8')
  const globbed = [...approved.matchAll(/'\/(docs\/policies\/[^']+\.md)'/g)].map((m) => m[1])
  if (globbed.slice().sort().join() !== docs.map((d) => d.file).sort().join()) problems.push(`${APPROVED}: the texts it bundles (${globbed.join(', ')}) are not the files in ${REGISTRY}`)
  for (const d of docs) {
    const path = join(root, d.file)
    if (!existsSync(path)) { problems.push(`${d.file}: missing`); continue }
    const v = headerVersion(readFileSync(path, 'utf8'))
    if (!v) problems.push(`${d.file}: not publishable (version line, effective date or a placeholder)`)
    else if (isReviewVersion(v)) problems.push(`${d.file}: states the Staging review version ${v}; a review text is never a current, public text (keep it in ${POLICY_REVIEW_DIR})`)
    else versions[d.key][v] = d.file
  }
  const dir = archiveDir(root)
  if (!dir) { problems.push(`${SERVED}: the archive glob (import.meta.glob('/<folder>/*.md', ...)) was not found`); return { versions, problems, archive: null } }
  const names = existsSync(join(root, dir)) ? readdirSync(join(root, dir)).filter((f) => f.endsWith('.md')).sort() : []
  for (const name of names) {
    const file = `${dir}/${name}`
    const d = docs.find((x) => name.startsWith(`${x.file.slice(x.file.lastIndexOf('/') + 1, -'.md'.length)}-`))
    if (!d) { problems.push(`${file}: names no member document (expected <current file name>-<version>.md)`); continue }
    const version = name.slice(d.file.slice(d.file.lastIndexOf('/') + 1).length - '.md'.length + 1, -'.md'.length)
    const stated = headerVersion(readFileSync(join(root, file), 'utf8'))
    if (!PUBLISHABLE_VERSION.test(version)) problems.push(`${file}: "${version}" is not a publishable version`)
    else if (isReviewVersion(version)) problems.push(`${file}: ${version} is a Staging review version; the archive keeps published texts only (keep it in ${POLICY_REVIEW_DIR})`)
    else if (stated !== version) problems.push(`${file}: its header states ${stated ?? 'no publishable version'}, not ${version}, so the app won't serve it`)
    else if (versions[d.key][version]) {
      if (readFileSync(join(root, file), 'utf8') !== readFileSync(join(root, versions[d.key][version]), 'utf8')) problems.push(`${file}: ${d.key} ${version} is also the current text, with different wording`)
    } else versions[d.key][version] = file
  }
  // Staging review texts: their own folder, never counted as carried for a requirement Production or a migration can make.
  const review = Object.fromEntries(docs.map((d) => [d.key, {}]))
  const rdir = reviewDir(root)
  const rnames = rdir && existsSync(join(root, rdir)) ? readdirSync(join(root, rdir)).filter((f) => f.endsWith('.md')).sort() : []
  for (const name of rnames) {
    const file = `${rdir}/${name}`
    const d = docs.find((x) => name.startsWith(`${x.file.slice(x.file.lastIndexOf('/') + 1, -'.md'.length)}-`))
    if (!d) { problems.push(`${file}: names no member document (expected <current file name>-<review version>.md)`); continue }
    const version = name.slice(d.file.slice(d.file.lastIndexOf('/') + 1).length - '.md'.length + 1, -'.md'.length)
    const stated = headerVersion(readFileSync(join(root, file), 'utf8'))
    if (!isReviewVersion(version)) problems.push(`${file}: "${version}" is not a Staging review version (for example 1.5-review); published texts belong in the archive`)
    else if (stated !== version) problems.push(`${file}: its header states ${stated ?? 'no publishable version'}, not ${version}, so Staging won't serve it`)
    else review[d.key][version] = file
  }
  return { versions, problems, archive: dir, review }
}

/** Versions a migration can require: literal ops.set_policy_requirements calls and ops.policy_requirements rows. */
export function migrationRequirements(root = ROOT) {
  const dir = join(root, 'supabase/migrations')
  const out = []
  for (const name of readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) {
    const sql = readFileSync(join(dir, name), 'utf8').replace(/--[^\n]*/g, '')
    for (const m of sql.matchAll(/ops\.set_policy_requirements\s*\(\s*'[^']*'\s*,\s*('[^']*'|null)\s*,\s*('[^']*'|null)\s*,\s*('[^']*'|null)\s*,\s*('[^']*'|null)/gi)) {
      DOCUMENT_KEYS.forEach((key, i) => {
        if (m[i + 1].toLowerCase() !== 'null') out.push({ migration: name, key, version: m[i + 1].slice(1, -1) })
      })
    }
    for (const ins of sql.matchAll(/insert\s+into\s+ops\.policy_requirements\b[^;]*/gi)) {
      for (const t of ins[0].matchAll(/\(\s*'(terms|privacy|standards|rewards)'\s*,\s*'([^']*)'/g)) out.push({ migration: name, key: t[1], version: t[2] })
    }
  }
  return out
}

/** Member Production's required versions as recorded, or null while none are required. */
export function recordedRequirement(root = ROOT) {
  const r = JSON.parse(readFileSync(join(root, REQUIRED_RECORD), 'utf8'))
  return r.memberProduction ?? null
}

export function run(root = ROOT) {
  const { versions, problems, archive, review } = bundled(root)
  const need = []
  for (const r of migrationRequirements(root)) need.push({ ...r, why: `${r.migration} can require it` })
  let recorded = null
  try {
    recorded = recordedRequirement(root)
  } catch (e) {
    problems.push(`${REQUIRED_RECORD}: ${e.message}`)
  }
  if (recorded !== null) {
    if (typeof recorded !== 'object' || Object.keys(recorded).sort().join() !== DOCUMENT_KEYS.slice().sort().join()) {
      problems.push(`${REQUIRED_RECORD}: memberProduction must give all four documents (${DOCUMENT_KEYS.join(', ')}) or be null`)
    } else {
      for (const key of DOCUMENT_KEYS) need.push({ key, version: recorded[key], why: `member Production requires it (${REQUIRED_RECORD})` })
    }
  }
  for (const n of need) {
    if (!PUBLISHABLE_VERSION.test(n.version ?? '')) problems.push(`${n.key} "${n.version}": not a version the database accepts (${n.why})`)
    else if (isReviewVersion(n.version)) {
      problems.push(`${n.key} ${n.version} is a Staging review version, but ${n.why}. Only Staging may require a review version (in the SQL Editor); no Production build carries its text. Publish it under a published version first (docs/policies/PUBLISHING.md).`)
    } else if (!versions[n.key]?.[n.version]) {
      const file = documents(root).find((d) => d.key === n.key)?.file ?? '<current file>.md'
      const keep = `${archive ?? '<archive>'}/${file.slice(file.lastIndexOf('/') + 1, -'.md'.length)}-${n.version}.md`
      problems.push(`${n.key} ${n.version} is not in the app's bundle, but ${n.why}. Keep its text, as published, in ${keep} (docs/policies/PUBLISHING.md).`)
    }
  }
  return { problems, versions, need, recorded, review }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const r = run()
  if (r.problems.length) {
    for (const p of r.problems) console.error(`::error::${p}`)
    console.error(`\nPolicy versions: ${r.problems.length} problem(s). See docs/policies/PUBLISHING.md and docs/RELEASE-GOVERNANCE.md rule 6.`)
    process.exit(1)
  }
  const carried = Object.entries(r.versions).map(([k, v]) => `${k} ${Object.keys(v).join(', ')}`).join('; ')
  const staging = Object.entries(r.review ?? {}).filter(([, v]) => Object.keys(v).length).map(([k, v]) => `${k} ${Object.keys(v).join(', ')}`).join('; ')
  console.log(`Policy versions: the app carries ${carried}; every version that can be required (${r.need.length} checked) is among them.${staging ? ` Staging review texts (Staging builds only, never required by Production): ${staging}.` : ''}`)
}
