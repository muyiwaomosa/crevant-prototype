#!/usr/bin/env node
// The post-media dependency of the focus_areas and member_preferences switches
// (founder direction of Dec 3, section 9; 17-HELD-RELEASE-PLAN.md section 5).
//
// 20270104100000 (focus_areas) and 20270108000000 (member_preferences) write
// deletion register rows of kinds focus_areas:changed and
// creator_signals:changed. Only a post-media build whose REPORTED_CHANGES names
// both reports them to its log (which outlives a database restore); an older
// build leaves them unreported. So post-media must be redeployed to staging,
// and proven to be that build, BEFORE either switch is turned on.
//
//   node scripts/functions/post-media-ready.mjs check --source-root <export of a commit>
//       Static: that commit's post-media reports both kinds. Run by
//       verify-functions.yml (staging, post-media, deployed) after it has
//       proven the served build is exactly that commit's source.
//   node scripts/functions/post-media-ready.mjs live
//       The founder's gate, run on their computer immediately before turning
//       focus_areas or member_preferences on (21-STAGING-ACCEPTANCE-PLAN.md):
//       reads the build staging's post-media is serving NOW (an unauthenticated
//       POST, refused, changes nothing), requires its commit to be on
//       origin/staging, recomputes that commit's post-media digest, which must
//       equal the served one, and then the static check. Prints READY or
//       refuses (exit 1).
// Test only: live --base-url http://127.0.0.1:<port> --anchor <git ref>
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { importClosure, sourceDigest } from './source-digest.mjs'

const ROOT = fileURLToPath(new URL('../..', import.meta.url))
/** The register kinds the two switches create (each must be reported before its switch is on). */
export const REQUIRED_KINDS = { focus_areas: 'focus_areas:changed', member_preferences: 'creator_signals:changed' }

/** Problems with a post-media source export; [] when it reports every required kind. */
export function sourceProblems(root) {
  let closure
  try { closure = importClosure(root, 'post-media') } catch (e) { return [`post-media could not be read: ${e.message}`] }
  const text = closure.map((rel) => readFileSync(join(root, 'supabase', 'functions', rel), 'utf8')).join('\n')
  const m = /REPORTED_CHANGES\s*=\s*new Set\(\[([\s\S]*?)\]\)/.exec(text)
  if (!m) return ['post-media has no REPORTED_CHANGES list (an older build): redeploy it from the staging tip']
  const listed = new Set([...m[1].matchAll(/'([a-z_]+:[a-z_]+)'/g)].map((x) => x[1]))
  return Object.entries(REQUIRED_KINDS).filter(([, kind]) => !listed.has(kind)).map(([sw, kind]) => `post-media does not report ${kind}, so ${sw} must stay off: redeploy post-media from the staging tip first`)
}

/** Parses an X-Splitpost-Build value "<40 hex commit>.<64 hex digest>". */
export function parseBuild(value) {
  const m = /^([0-9a-f]{40})\.([0-9a-f]{64})$/.exec(String(value ?? ''))
  return m ? { commit: m[1], digest: m[2] } : null
}

const git = (args, opts = {}) => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], ...opts })

export async function live({ baseUrl, anchor = 'origin/staging', fetchImpl = fetch } = {}) {
  const problems = []
  let base = baseUrl
  if (base !== undefined) {
    if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(base)) return { ready: false, problems: ['--base-url is for the script\'s own tests only (http://127.0.0.1:<port>)'] }
  } else {
    const projects = JSON.parse(git(['show', 'origin/main:config/supabase-projects.json']))
    base = `https://${projects.staging.ref}.supabase.co/functions/v1`
  }
  let served = null
  try {
    const r = await fetchImpl(`${base}/post-media/photo`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })
    await r.body?.cancel?.()
    served = r.headers.get('x-splitpost-build')
  } catch (e) {
    return { ready: false, problems: [`staging post-media could not be reached (${e.message})`] }
  }
  const build = parseBuild(served)
  if (!build) return { ready: false, problems: [`staging post-media serves no recognisable build (${served ?? 'none'}): it is not deployed by scripts/functions/deploy.mjs`] }
  try { git(['merge-base', '--is-ancestor', build.commit, anchor]) } catch { problems.push(`the served post-media commit ${build.commit.slice(0, 12)} is not on ${anchor}`) }
  if (problems.length) return { ready: false, served, problems }
  const tmp = mkdtempSync(join(tmpdir(), 'post-media-ready-'))
  try {
    execFileSync('sh', ['-c', 'git archive --format=tar "$1" supabase/functions | tar -x -C "$2"', 'sh', build.commit, tmp], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] })
    const digest = sourceDigest(tmp, 'post-media')
    if (digest !== build.digest) problems.push(`the served digest is not ${build.commit.slice(0, 12)}'s post-media source: the deployment does not match its commit`)
    else problems.push(...sourceProblems(tmp))
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }
  return { ready: problems.length === 0, served, problems }
}

if (/[\\/]scripts[\\/]functions[\\/]post-media-ready\.mjs$/.test(process.argv[1] ?? '')) {
  const [action, ...rest] = process.argv.slice(2)
  const opt = (k) => { const i = rest.indexOf(k); return i < 0 ? undefined : rest[i + 1] }
  const done = (problems, ok) => {
    for (const p of problems) console.log(`::error::${p}`)
    if (problems.length) { console.log('NOT READY: focus_areas and member_preferences must stay off.'); process.exit(1) }
    console.log(ok)
  }
  if (action === 'check') {
    const root = opt('--source-root')
    if (!root) { console.error('--source-root is required'); process.exit(2) }
    done(sourceProblems(root), 'post-media reports focus_areas:changed and creator_signals:changed.')
  } else if (action === 'live') {
    if (opt('--base-url') === undefined) git(['fetch', '--quiet', 'origin', 'main', 'staging'])
    const r = await live({ baseUrl: opt('--base-url'), anchor: opt('--anchor') ?? 'origin/staging' })
    done(r.problems, `READY: staging post-media serves ${r.served}, which reports both kinds. focus_areas, then member_preferences, may be switched on, one at a time.`)
  } else {
    console.error('usage: post-media-ready.mjs check --source-root <dir> | live')
    process.exit(2)
  }
}
