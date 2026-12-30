#!/usr/bin/env node
// The platform version the deploy script observed, recorded where the verify
// workflow can read it without any new secret (docs/FUNCTIONS-DEPLOYMENT.md,
// "Deployment version evidence").
//
// After a deploy or rollback passes its own checks, scripts/functions/deploy.mjs
// (with the founder's `gh` login) posts a commit status on the deployed commit:
//   context      functions-deploy/<target>/<function>
//   description  deploy.mjs observed platform version <N> on <ref>, digest <first 16 of the source digest>
// .github/workflows/verify-functions.yml reads the commit's statuses with its
// own read-only GITHUB_TOKEN and fails unless the latest such record, posted
// by the repository owner, names this project and exactly the deployed_version
// it was given. Deployments made before the record existed have none: for
// those (no record by the owner at all, on this commit), the reviewed ledger
// on main (config/function-deployments.json) stands in, and passes only with
// an entry for exactly this target, project, function, commit and version
// whose build is this commit's source digest. A typed version that differs from what the deploy script saw
// on the platform (the Dec 1 "v1" rows) can no longer pass.
//
//   node scripts/functions/deploy-record.mjs check --statuses <file> --target <t> --function <f>
//        --commit <sha> --version <n> --owner <login> [--source-root <export of the commit>] [--config-root <dir>]
// With --source-root, the record's digest must also be that commit's source digest.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { sourceDigest } from './source-digest.mjs'
import { ledgerProblems } from './ledger.mjs'

export const RECORD_PREFIX = 'functions-deploy'
const DESCRIPTION = /^deploy\.mjs observed platform version ([1-9][0-9]{0,5}) on ([a-z0-9]{20}), digest ([0-9a-f]{16})$/

/** The commit status context for one function on one target. */
export function recordContext(target, fn) {
  return `${RECORD_PREFIX}/${target}/${fn}`
}

/** The commit status description (at most 140 characters, as GitHub requires). */
export function recordDescription({ version, ref, build }) {
  if (!Number.isInteger(version) || version < 1) throw new Error('the recorded version must be a positive integer')
  const digest = String(build ?? '').split('.')[1] ?? ''
  if (!/^[0-9a-f]{64}$/.test(digest)) throw new Error('the build stamp must be "<commit>.<64 hex digest>"')
  const d = `deploy.mjs observed platform version ${version} on ${ref}, digest ${digest.slice(0, 16)}`
  if (!DESCRIPTION.test(d) || d.length > 140) throw new Error('could not form the version record')
  return d
}

/** { version, ref, digest16 } from a description, or null when it is not one of ours. */
export function parseRecord(description) {
  const m = DESCRIPTION.exec(String(description ?? ''))
  return m ? { version: Number(m[1]), ref: m[2], digest16: m[3] } : null
}

/**
 * Checks the deployed_version given to the verify workflow against the latest
 * record the deploy script posted for this target and function on this commit.
 * statuses: GitHub's list for the commit. Only records by the repository owner
 * count. Returns { ok, message, recorded }.
 */
export function checkRecordedVersion(statuses, { target, ref, fn, version, owner, digest, commit, ledger }) {
  if (!Array.isArray(statuses)) return { ok: false, message: 'the commit\'s statuses could not be read' }
  const want = /^[1-9][0-9]{0,5}$/.test(String(version ?? '')) ? Number(version) : NaN
  if (!Number.isInteger(want)) return { ok: false, message: `deployed_version must be a positive whole number (got ${version})` }
  const context = recordContext(target, fn)
  const ours = statuses
    .filter((s) => s && s.context === context && s.creator?.login === owner)
    .sort((a, b) => String(b.created_at ?? '').localeCompare(String(a.created_at ?? '')) || (b.id ?? 0) - (a.id ?? 0))
  if (ours.length === 0) {
    const others = statuses.filter((s) => s && s.context === context).length
    const ignored = others ? ` (${others} record(s) by someone else ignored)` : ''
    // Fallback for deployments made before the record existed: the reviewed ledger on main.
    if (ledger !== undefined) {
      const problems = ledgerProblems(ledger)
      if (problems.length) return { ok: false, message: `no deploy record (${context}) on this commit, and the ledger is invalid: ${problems.join('; ')}` }
      const entries = ledger.deployments.filter((e) => e.target === target && e.ref === ref && e.function === fn && e.commit === commit)
      const entry = entries.find((e) => e.version === want)
      if (!entry) {
        const have = entries.map((e) => `v${e.version}`).join(', ')
        return { ok: false, message: `no deploy record (${context}) by ${owner} on this commit${ignored}, and the ledger has ${have ? `only ${have}` : 'no entry'} for ${fn} on ${target} (${ref}) at this commit, not v${want}` }
      }
      if (digest !== undefined && entry.build !== `${commit}.${digest}`) return { ok: false, message: `the ledger's ${fn} v${want} entry is for build ${entry.build}, not this commit's ${commit}.${digest}` }
      return { ok: true, message: `no deploy record on this commit (deployed before records existed); the reviewed ledger approves ${fn} v${want} on ${target} (${ref}) at this commit, build matching${ignored}`, ledgerEntry: entry }
    }
    return { ok: false, message: `no deploy record (${context}) by ${owner} on this commit${others ? ` (${others} by someone else, ignored)` : ''}: scripts/functions/deploy.mjs records the platform version it observed after every deploy and rollback; without it the deployed version cannot be checked` }
  }
  const latest = ours[0]
  const rec = parseRecord(latest.description)
  if (!rec) return { ok: false, message: `the latest ${context} record is not one the deploy script writes: "${String(latest.description ?? '').slice(0, 140)}"` }
  if (rec.ref !== ref) return { ok: false, message: `the latest ${context} record names project ${rec.ref}, not ${ref}`, recorded: rec }
  if (digest !== undefined && rec.digest16 !== String(digest).slice(0, 16)) return { ok: false, message: `the latest ${context} record is for source digest ${rec.digest16}, not this commit's ${String(digest).slice(0, 16)}`, recorded: rec }
  if (rec.version !== want) return { ok: false, message: `the deploy script recorded platform version ${rec.version} for ${fn} on ${target} at this commit, not ${want}: deployed_version must be the version the deploy script observed`, recorded: rec }
  return { ok: true, message: `the deploy script recorded platform version ${rec.version} for ${fn} on ${target} (${ref}) at this commit, as given`, recorded: rec }
}

function parse(argv) {
  const o = {}
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i]
    if (!['--statuses', '--target', '--function', '--commit', '--version', '--owner', '--source-root', '--config-root'].includes(k)) throw new Error(`unknown option ${k}`)
    o[k.slice(2)] = argv[++i]
  }
  return o
}

export function runCheck(o) {
  if (!['staging', 'member-production'].includes(o.target)) throw new Error('--target must be staging or member-production')
  if (!['avatar', 'post-media', 'waitlist-bridge', 'classify-posts', 'push-notifications'].includes(o.function)) throw new Error('--function must be avatar, post-media, waitlist-bridge, classify-posts or push-notifications')
  if (o.function === 'classify-posts' && o.target !== 'staging') throw new Error('classify-posts is verified on staging only')
  if (!/^[0-9a-f]{40}$/.test(o.commit ?? '')) throw new Error('--commit must be a full 40 character SHA')
  if (!/^[A-Za-z0-9-]{1,39}$/.test(o.owner ?? '')) throw new Error('--owner must be a GitHub login')
  const projects = JSON.parse(readFileSync(join(o['config-root'] ?? '.', 'config/supabase-projects.json'), 'utf8'))
  const ref = o.target === 'staging' ? projects.staging?.ref : projects.memberProduction?.ref
  if (!/^[a-z0-9]{20}$/.test(ref ?? '')) throw new Error(`no valid ${o.target} reference in config/supabase-projects.json`)
  const statuses = JSON.parse(readFileSync(o.statuses, 'utf8'))
  const digest = o['source-root'] ? sourceDigest(o['source-root'], o.function) : undefined
  const ledger = JSON.parse(readFileSync(join(o['config-root'] ?? '.', 'config/function-deployments.json'), 'utf8'))
  return checkRecordedVersion(statuses, { target: o.target, ref, fn: o.function, version: o.version, owner: o.owner, digest, commit: o.commit, ledger })
}

if (/[\\/]scripts[\\/]functions[\\/]deploy-record\.mjs$/.test(process.argv[1] ?? '')) {
  const [cmd, ...rest] = process.argv.slice(2)
  try {
    if (cmd !== 'check') throw new Error('usage: deploy-record.mjs check --statuses <file> --target <t> --function <f> --commit <sha> --version <n> --owner <login>')
    const r = runCheck(parse(rest))
    if (!r.ok) {
      console.log(`::error title=Deployed version::${r.message}`)
      process.exit(1)
    }
    console.log(`PASS  ${r.message}`)
  } catch (e) {
    console.log(`::error title=Deployed version::${e.message}`)
    process.exit(1)
  }
}
