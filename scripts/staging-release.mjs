#!/usr/bin/env node
// The staging release gate (founder direction of Dec 3, section 1: independent
// deployment from a protected `staging` branch). docs/sp-mvp-ext-001/20-STAGING-RELEASE-STRUCTURE.md.
//
// Every workflow that uses the GitHub `staging` environment runs this before
// it reads a staging secret:
//
//   node scripts/staging-release.mjs gate
//
// It refuses (exit 1, nothing else done) unless ALL of these hold:
//   * the run is on refs/heads/staging (never main, never another branch);
//   * the `staging` branch is protected by an active ruleset that requires a
//     pull request and the CI checks, and blocks force pushes and deletion
//     (approvals: the repository has one person, who cannot approve their
//     own pull request; their review is merging it, and approving the
//     `staging` environment) (GitHub's own list of the rules in force on
//     the branch, GET repos/{repo}/rules/branches/staging);
//   * the run's commit is the CURRENT tip of `staging` (an old commit, or a
//     re-run after `staging` moved, is refused), so it is reachable from it;
//   * that commit carries a signature GitHub verified, and was made by GitHub
//     itself when a pull request was merged (committer web-flow, with the
//     pull request number in its message): it came through a reviewed PR;
//   * the workflow's EXPECTED_PROJECT_REF is the staging project in
//     config/supabase-projects.json and is neither Production project (the
//     waitlist project or member Production).
// It reads only with the run's own read-only token (contents: read), and
// records the commit, its pull request and the project in the run summary.
//
// The same checks are exported for scripts/functions/deploy.mjs (Edge
// Functions are deployed to staging only from the protected staging tip) and
// for the tests.
import { execFileSync } from 'node:child_process'
import { appendFileSync } from 'node:fs'
import { REF, loadProjectRefs } from './supabase-projects.mjs'

export const STAGING_BRANCH = 'staging'
export const STAGING_GIT_REF = 'refs/heads/staging'
/** The step name every staging workflow uses for the gate (the tests look for it). */
export const GATE_STEP_NAME = 'The run is on the protected staging branch at a verified, reviewed commit'
const SHA = /^[0-9a-f]{40}$/
/**
 * The only commit fields the gate checks. `gh api repos/{repo}/commits/{sha}`
 * returns the whole diff too: a squash-merged promotion touching hundreds of
 * files is over a megabyte, beyond Node's default output buffer, and the read
 * then failed ("the commit could not be read"). Asking GitHub for just these
 * fields keeps the answer small whatever the size of the promotion; nothing
 * the checks use is dropped.
 */
export const COMMIT_FIELDS_JQ = '{sha: .sha, committer: {login: .committer.login}, commit: {message: .commit.message, verification: {verified: .commit.verification.verified, reason: .commit.verification.reason}}}'
/** The `gh api` arguments that read a commit for the checks. */
export function commitReadArgs(repo, sha) {
  return ['api', `repos/${repo}/commits/${sha}`, '--jq', COMMIT_FIELDS_JQ]
}
/** Output buffer for every GitHub read here (the branch and rules answers are small; this is a margin). */
export const GH_MAX_BUFFER = 16 * 1024 * 1024
/** The ruleset rules that must be in force on `staging` (20-STAGING-RELEASE-STRUCTURE.md section 2). */
export const REQUIRED_RULES = ['pull_request', 'required_status_checks', 'non_fast_forward', 'deletion']

/** What the rules in force on `staging` lack; [] when the branch is protected as required. */
export function protectionProblems(rules) {
  if (!Array.isArray(rules)) return ['the rules in force on the staging branch could not be read']
  const types = new Set(rules.map((r) => r?.type))
  const missing = REQUIRED_RULES.filter((t) => !types.has(t))
  const problems = missing.length ? [`the staging branch is not protected as required (missing rules: ${missing.join(', ')}): apply the staging ruleset first (20-STAGING-RELEASE-STRUCTURE.md)`] : []
  const checks = rules.filter((r) => r?.type === 'required_status_checks')
  if (checks.length && !checks.some((r) => (r.parameters?.required_status_checks ?? []).length > 0)) problems.push('the staging ruleset requires status checks but names none')
  return problems
}

/**
 * Problems with a project reference a staging run would touch; [] when it is
 * exactly the staging project and no Production project.
 */
export function stagingProjectProblems(ref, refs = loadProjectRefs()) {
  const problems = []
  if (typeof ref !== 'string' || !REF.test(ref)) return ['the expected project reference is missing or malformed']
  if (refs.production && ref === refs.production) problems.push('the expected project is the waitlist Production project: a staging run never touches Production')
  if (refs.memberProduction && ref === refs.memberProduction) problems.push('the expected project is the member Production project: a staging run never touches Production')
  if (!refs.staging || !REF.test(refs.staging)) problems.push('config/supabase-projects.json has no valid staging reference')
  else if (ref !== refs.staging) problems.push(`the expected project ${ref} is not the staging project in config/supabase-projects.json`)
  return problems
}

/** The pull request number GitHub writes into a merge or squash commit's first line, or null. */
export function pullRequestNumber(message) {
  const first = String(message ?? '').split('\n')[0]
  const m = /^Merge pull request #(\d+) from /.exec(first) ?? / \(#(\d+)\)$/.exec(first)
  return m ? Number(m[1]) : null
}

/**
 * Problems with a staging release commit; [] when it may be used.
 *   githubRef  the run's ref (GITHUB_REF), or for a local deploy 'refs/heads/staging'
 *   sha        the commit about to be used
 *   branch     GET repos/{repo}/branches/staging
 *   rules      GET repos/{repo}/rules/branches/staging (the rules in force)
 *   commit     GET repos/{repo}/commits/{sha}
 */
export function releaseCommitProblems({ githubRef, sha, branch, rules, commit }) {
  const problems = []
  if (githubRef !== STAGING_GIT_REF) problems.push(`staging releases run only from ${STAGING_GIT_REF} (this run is on ${githubRef || 'no ref'})`)
  if (typeof sha !== 'string' || !SHA.test(sha)) problems.push('the commit must be a full 40 character SHA')
  if (!branch || branch.name !== STAGING_BRANCH) problems.push('the staging branch could not be read')
  else {
    problems.push(...protectionProblems(rules))
    if (branch.commit?.sha !== sha) problems.push(`the commit ${String(sha).slice(0, 12)} is not the current tip of staging (${String(branch.commit?.sha ?? 'unknown').slice(0, 12)}): run from the tip`)
  }
  if (!commit || commit.sha !== sha) problems.push('the commit could not be read')
  else {
    const v = commit.commit?.verification
    if (v?.verified !== true) problems.push(`the commit's signature is not verified by GitHub (${v?.reason ?? 'unsigned'})`)
    if (commit.committer?.login !== 'web-flow') problems.push('the commit was not made by GitHub merging a pull request (committer is not web-flow)')
    if (pullRequestNumber(commit.commit?.message) === null) problems.push('the commit message does not name the pull request that merged it (use "Create a merge commit" or "Squash and merge")')
  }
  return problems
}

/** The run summary lines (Markdown) recording what was released. */
export function summaryLines({ workflow, sha, commit, ref, actor }) {
  return [
    '### Staging release commit',
    '',
    '| Item | Value |',
    '| --- | --- |',
    `| Workflow | ${workflow} |`,
    `| Branch | ${STAGING_BRANCH} (protected) |`,
    `| Commit | \`${sha}\` |`,
    `| Pull request | #${pullRequestNumber(commit?.commit?.message)} |`,
    `| Signature | verified by GitHub (${commit?.commit?.verification?.reason ?? ''}) |`,
    `| Project | ${ref} (staging) |`,
    `| Started by | ${actor} |`,
    '',
  ]
}

function ghApi(args) {
  return JSON.parse(execFileSync('gh', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: GH_MAX_BUFFER }))
}

function gate(env) {
  const repo = env.GITHUB_REPOSITORY
  const sha = env.GITHUB_SHA
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo ?? '')) return ['GITHUB_REPOSITORY is not set']
  const projectProblems = stagingProjectProblems(env.EXPECTED_PROJECT_REF)
  if (projectProblems.length) return projectProblems
  let branch = null
  let rules = null
  let commit = null
  try { branch = ghApi(['api', `repos/${repo}/branches/${STAGING_BRANCH}`]) } catch { /* reported below */ }
  try { rules = ghApi(['api', `repos/${repo}/rules/branches/${STAGING_BRANCH}`]) } catch { /* reported below */ }
  if (SHA.test(sha ?? '')) {
    try { commit = ghApi(commitReadArgs(repo, sha)) } catch { /* reported below */ }
  }
  const problems = releaseCommitProblems({ githubRef: env.GITHUB_REF, sha, branch, rules, commit })
  if (!problems.length && env.GITHUB_STEP_SUMMARY) {
    appendFileSync(env.GITHUB_STEP_SUMMARY, summaryLines({ workflow: env.GITHUB_WORKFLOW, sha, commit, ref: env.EXPECTED_PROJECT_REF, actor: env.GITHUB_ACTOR }).join('\n') + '\n')
  }
  return problems
}

if (/[\\/]scripts[\\/]staging-release\.mjs$/.test(process.argv[1] ?? '')) {
  const [action] = process.argv.slice(2)
  if (action !== 'gate') {
    console.error('usage: node scripts/staging-release.mjs gate')
    process.exit(2)
  }
  const problems = gate(process.env)
  if (problems.length) {
    for (const p of problems) console.log(`::error::${p}`)
    console.log('Refused: nothing was done.')
    process.exit(1)
  }
  console.log(`::notice title=Staging release commit::ref=${process.env.GITHUB_REF} commit=${process.env.GITHUB_SHA} project=${process.env.EXPECTED_PROJECT_REF}`)
}
