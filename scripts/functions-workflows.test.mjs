// Structure tests for Phase 1B-2 (Edge Function deployment safeguards):
// the independent verify workflow, the committed references and approvals,
// and the agreements between the deploy script, the verifier, the policy and
// the member database workflow. Each workflow rule is also shown to catch a
// deliberate break of the real file.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { ledgerProblems } from './functions/ledger.mjs'
import { evidenceAnnotation, originsFor, platformNote, ROUTES } from './functions/verify.mjs'
import { checkVerifyEvidence } from './functions/deploy.mjs'

const root = new URL('..', import.meta.url).pathname
const read = (p) => readFileSync(join(root, p), 'utf8')
const noComments = (t) => t.replace(/^\s*#.*$/gm, '')
const VERIFY = '.github/workflows/verify-functions.yml'
// Member Production is verified from main, staging from the protected staging branch (20-STAGING-RELEASE-STRUCTURE.md).
const OWNER_IF = "    if: github.actor == github.repository_owner && github.triggering_actor == github.repository_owner && ((github.ref == 'refs/heads/main' && inputs.target == 'member-production') || (github.ref == 'refs/heads/staging' && inputs.target == 'staging'))"
const walk = (dir) => readdirSync(join(root, dir)).flatMap((n) => (statSync(join(root, dir, n)).isDirectory() ? walk(join(dir, n)) : [join(dir, n)]))

const RULES = [
  ['started by hand only', (t) => (/^on:\n {2}workflow_dispatch:$/m.test(t) && !/^ {2}(push|pull_request|pull_request_target|schedule|workflow_run|repository_dispatch|workflow_call):/m.test(t) ? null : 'not workflow_dispatch only')],
  ['member Production from main, staging from staging, started and re-run by the owner only', (t) => (t.split('\n').filter((l) => l === OWNER_IF).length === 1 && (t.match(/^ {4}if:/gm) ?? []).length === 1 ? null : 'owner condition missing')],
  ['read-only permission, no secret, no variable, no environment', (t) => {
    const c = noComments(t)
    if (!/^permissions:\n {2}contents: read\n {2}statuses: read\n\n/m.test(c) || (c.match(/permissions:/g) ?? []).length !== 1) return 'permissions widened'
    if (/secrets\.|vars\.|environment:/.test(c)) return 'a secret, variable or environment is named'
    // The only token is the run's own (read-only above), for the deploy record.
    if ((c.match(/\$\{\{ github\.token \}\}/g) ?? []).length !== 1 || /GH_TOKEN|GITHUB_TOKEN/.test(c.replace('GH_TOKEN: ${{ github.token }}', ''))) return 'a token used beyond the deploy record'
    return null
  }],
  ['its own queue, separate from every database workflow', (t) => (/^concurrency:\n {2}group: verify-functions-\$\{\{ inputs\.target \}\}\n {2}cancel-in-progress: false$/m.test(t) ? null : 'wrong queue')],
  ['never deploys, deletes or uses the Supabase CLI', (t) => (/supabase |functions (deploy|delete)|deploy\.mjs/.test(noComments(t)) ? 'deploys something' : null)],
  ['the run title records exactly what was verified', (t) => (t.includes('run-name: verify ${{ inputs.target }} ${{ inputs.function }} ${{ inputs.mode }} ${{ inputs.expected_commit }} v${{ inputs.deployed_version }}\n') ? null : 'run-name changed')],
  ['inputs reach commands only through env (no injection)', (t) => {
    const runs = [...t.matchAll(/^ {8}run: (\|\n(?: {10}.*\n)+|.*\n)/gm)].map((m) => m[1])
    return runs.some((r) => /\$\{\{/.test(r)) ? 'an expression inside run' : null
  }],
  ['the commit must be on the release branch, and the source is exported from it', (t) => (t.includes('git merge-base --is-ancestor "$EXPECTED_COMMIT" HEAD') && t.includes('git archive --format=tar "$EXPECTED_COMMIT" supabase/functions') && /fetch-depth: 0/.test(t) ? null : 'commit checks missing')],
  ['deployed_version must equal the platform version the deploy script recorded for the commit, before verifying', (t) => {
    const c = noComments(t)
    const step = /- name: The deployed version is the one the deploy script observed for this commit\n {8}if: inputs\.mode == 'deployed'\n {8}env:\n {10}GH_TOKEN: \$\{\{ github\.token \}\}\n(?: {10}.*\n)+ {8}run: \|\n {10}set -euo pipefail\n {10}gh api --paginate "repos\/\$GITHUB_REPOSITORY\/commits\/\$EXPECTED_COMMIT\/statuses\?per_page=100" \| jq -s 'add \/\/ \[\]' > "\$RUNNER_TEMP\/statuses\.json"\n {10}node scripts\/functions\/deploy-record\.mjs check --statuses "\$RUNNER_TEMP\/statuses\.json" --target "\$TARGET" --function "\$FUNCTION" \\\n {12}--commit "\$EXPECTED_COMMIT" --version "\$DEPLOYED_VERSION" --owner "\$GITHUB_REPOSITORY_OWNER" --source-root "\$RUNNER_TEMP\/src"\n/.exec(c)
    if (!step) return 'the deployed version check is missing or changed'
    if (!/ {10}DEPLOYED_VERSION: \$\{\{ inputs\.deployed_version \}\}\n/.test(step[0])) return 'the check is not given the input'
    if (c.indexOf(step[0]) > c.indexOf('- name: Verify (public requests only)') || c.indexOf(step[0]) < c.indexOf('git archive')) return 'the check must run after the export and before the verifier'
    return null
  }],
  ['the verifier runs with the real targets only (no test options)', (t) => (t.includes('run: node scripts/functions/verify.mjs --target "$TARGET" --function "$FUNCTION" --mode "$MODE" --commit "$EXPECTED_COMMIT" --source-root "$RUNNER_TEMP/src"') && !/--base-url|--config-root|--skip-absence/.test(noComments(t)) ? null : 'verifier call changed')],
]
for (const [name, rule] of RULES) test(`${VERIFY}: ${name}`, () => assert.equal(rule(read(VERIFY)), null))

const BREAKS = [
  ['started by hand only', (t) => t.replace('on:\n  workflow_dispatch:', 'on:\n  push:\n  workflow_dispatch:')],
  ['member Production from main, staging from staging, started and re-run by the owner only', (t) => t.replace(' && github.triggering_actor == github.repository_owner', '')],
  ['read-only permission, no secret, no variable, no environment', (t) => t.replace('    runs-on: ubuntu-latest', '    environment: members-production\n    runs-on: ubuntu-latest')],
  ['read-only permission, no secret, no variable, no environment', (t) => t.replace('          MODE: ${{ inputs.mode }}\n          EXPECTED_COMMIT', '          MODE: ${{ inputs.mode }}\n          TOKEN: ${{ secrets.SUPABASE_ACCESS_TOKEN }}\n          EXPECTED_COMMIT')],
  ['read-only permission, no secret, no variable, no environment', (t) => t.replace('  contents: read', '  contents: write')],
  ['its own queue, separate from every database workflow', (t) => t.replace('group: verify-functions-${{ inputs.target }}', 'group: deploy-database-members-production')],
  ['never deploys, deletes or uses the Supabase CLI', (t) => t.replace('run: node scripts/functions/verify.mjs', 'run: supabase functions deploy avatar && node scripts/functions/verify.mjs')],
  ['the run title records exactly what was verified', (t) => t.replace(' v${{ inputs.deployed_version }}\n', '\n')],
  ['inputs reach commands only through env (no injection)', (t) => t.replace('--target "$TARGET"', '--target "${{ inputs.target }}"')],
  ['the commit must be on the release branch, and the source is exported from it', (t) => t.replace('git merge-base --is-ancestor "$EXPECTED_COMMIT" HEAD ||', 'true ||')],
  ['the verifier runs with the real targets only (no test options)', (t) => t.replace('--source-root "$RUNNER_TEMP/src"\n', '--source-root "$RUNNER_TEMP/src" --skip-absence\n')],
  ['read-only permission, no secret, no variable, no environment', (t) => t.replace('  statuses: read', '  statuses: write')],
  ['read-only permission, no secret, no variable, no environment', (t) => t.replace('          FUNCTION: ${{ inputs.function }}\n          MODE', '          FUNCTION: ${{ inputs.function }}\n          GH_TOKEN: ${{ github.token }}\n          MODE')],
  ['deployed_version must equal the platform version the deploy script recorded for the commit, before verifying', (t) => t.replace('--version "$DEPLOYED_VERSION"', '--version "$DEPLOYED_VERSION" || true')],
  ['deployed_version must equal the platform version the deploy script recorded for the commit, before verifying', (t) => t.replace("        if: inputs.mode == 'deployed'\n        env:\n          GH_TOKEN", "        if: false\n        env:\n          GH_TOKEN")],
  ['deployed_version must equal the platform version the deploy script recorded for the commit, before verifying', (t) => t.replace('          DEPLOYED_VERSION: ${{ inputs.deployed_version }}\n        run: |\n          set -euo pipefail\n          gh api', '          DEPLOYED_VERSION: 1\n        run: |\n          set -euo pipefail\n          gh api')],
]
for (const [name, breakIt] of BREAKS) {
  test(`deliberate break caught: ${name}`, () => {
    const original = read(VERIFY)
    const broken = breakIt(original)
    assert.notEqual(broken, original, 'the break did not change the file (update the test)')
    assert.notEqual(RULES.find(([n]) => n === name)[1](broken), null)
  })
}

test('no workflow deploys or deletes an Edge Function; only the founder\'s script does', () => {
  for (const f of walk('.github/workflows')) {
    assert.ok(!/functions (deploy|delete)|scripts\/functions\/deploy\.mjs/.test(noComments(read(f))), f)
  }
})

test('the committed references match config, and functions read references only from them', () => {
  execFileSync('node', ['scripts/functions/projects-sync.mjs', '--check'], { cwd: root, stdio: 'pipe' })
  for (const f of walk('supabase/functions').filter((p) => p.endsWith('.ts') && !p.endsWith('.test.ts') && !p.endsWith('_shared/projects.ts'))) {
    assert.ok(!/'[a-z0-9]{20}'|https:\/\/[a-z0-9]{20}\.supabase/.test(read(f)), `${f} names a project itself`)
  }
  for (const fn of ['avatar', 'post-media']) assert.match(read(`supabase/functions/${fn}/index.ts`), /from '\.\.\/_shared\/policy\.ts'/)
  assert.match(read('supabase/functions/join-waitlist/index.ts'), /const projectAllowed = waitlistProjectAllowed\(Deno\.env\.get\('SUPABASE_URL'\) \?\? ''\)\nconst env = \(k: string\) => \(projectAllowed \? \(Deno\.env\.get\(k\) \?\? ''\) : ''\)\.trim\(\)/, 'join-waitlist reads no secret unless the project is allowed')
  assert.equal(read('supabase/functions/_shared/build-info.ts').match(/export const BUILD = '([^']*)'/)[1], 'unstamped', 'the repository copy is never stamped')
})

test('member Production is recorded (one valid project, not staging or the waitlist), founder-only photos approved, avatar, post-media and push-notifications on member Production in the ledger', () => {
  const p = JSON.parse(read('config/supabase-projects.json'))
  assert.match(p.memberProduction.ref, /^[a-z]{20}$/)
  assert.ok(![p.staging.ref, p.production.ref].includes(p.memberProduction.ref))
  assert.deepEqual({ name: p.memberProduction.name, region: p.memberProduction.region }, { name: 'splitpost-members-production', region: 'ca-central-1' })
  const a = JSON.parse(read('config/member-production.json'))
  assert.equal(a.postMediaFunctionApproved, true, 'founder-only photos: post-media may be deployed')
  assert.equal(a.photosApproved, true, 'founder-only photos: the switch may be turned on after its gate')
  assert.equal(a.invitationsApproved, true, 'controlled early access')
  const ledger = JSON.parse(read('config/function-deployments.json'))
  assert.deepEqual(ledgerProblems(ledger), [])
  // Member Production: avatar v1 at d2784151, and post-media v3 at 1fa2e7a (PB-2, approved with postMediaFunctionApproved), on this project.
  const member = ledger.deployments.filter((e) => e.target === 'member-production')
  assert.deepEqual(member.map((e) => [e.ref, e.function, e.commit, e.version]), [
    [p.memberProduction.ref, 'avatar', 'd2784151ef162e5967851f9d7a8849b7c8a617ef', 1],
    [p.memberProduction.ref, 'post-media', '1fa2e7aa4b243019d69ec8ded901a1a40b3117c8', 3],
    // SP-UX-001 Gate 2 (Dec 1): both at a49e48c.
    [p.memberProduction.ref, 'post-media', 'a49e48c7229f569927ef745061bf2e935ed324e8', 4],
    [p.memberProduction.ref, 'avatar', 'a49e48c7229f569927ef745061bf2e935ed324e8', 4],
    // SP-MVP-EXT-001 release (Dec 4, R5): post-media at 9b1ab72.
    [p.memberProduction.ref, 'post-media', '9b1ab728d50fb0495bc0fd50ed1c15abae66b342', 5],
    // SP-ACT-001 Gate 4 (Dec 9, G4-4): post-media at db1ef75.
    [p.memberProduction.ref, 'post-media', 'db1ef754084d7884cf45e723cb2d33b97beeac78', 6],
    // SP-PRODUCT-004A/004B combined release (Dec 17): post-media at 1d3a1f9.
    [p.memberProduction.ref, 'post-media', '1d3a1f9b79067eedb9c815140cf414d17b053c97', 9],
    // Splitpost v8.3 photos in comments (Dec 27): post-media at 5779c23.
    [p.memberProduction.ref, 'post-media', '5779c2372550e72a69e8de27d6afb8daa7350e7b', 13],
    // Phone notifications (Dec 30): push-notifications at 4497a1c.
    [p.memberProduction.ref, 'push-notifications', '4497a1cce26ca9bc2e5c680b1d0283ea6a5a9e71', 1],
    // 20 minute video pilot (Dec 31): post-media at 7b2fc5a.
    [p.memberProduction.ref, 'post-media', '7b2fc5abb50ae5475685ca1afc258cad029b22e4', 15],
    // Ad files, video thumbnails and the unread request body fix (Dec 31): post-media at 88e9ef9. Version 16 (025ac8d) never
    // passed its verification, so it has no entry.
    [p.memberProduction.ref, 'post-media', '88e9ef9d843c83ad6d2e543cd8f9943b96a022f5', 17],
  ])
  assert.ok(ledger.deployments.every((e) => ['avatar', 'post-media', 'push-notifications'].includes(e.function)), 'only avatar, post-media and push-notifications are in the ledger (never join-waitlist)')
  assert.match(read('docs/function-evidence-log.md'), /\| Time \(UTC\) \| Action \| Target \| Project \| Function \| Commit \| Version \| Operator \| Reason \| Result \|/)
})

test('the deploy script, the verifier, the policy and the database workflow agree', () => {
  const deploy = read('scripts/functions/deploy.mjs')
  const db = read('.github/workflows/deploy-db-members-production.yml')
  assert.ok(db.includes('run-name: member database ${{ inputs.mode }} at ${{ inputs.expected_commit }}\n'), 'the database run title the deploy script matches')
  assert.ok(deploy.includes('`member database check at ${commit}`'))
  const step = /const DB_STEP = '([^']+)'/.exec(deploy)[1]
  assert.ok(db.includes(`- name: ${step}\n`), 'the identity step name the deploy script requires exists in the database workflow')
  assert.ok(deploy.includes('`verify ${target} ${entry.function} deployed ${entry.commit} v${entry.version}`'), 'the verification title the rollback check matches')
  const policy = read('supabase/functions/_shared/policy.ts')
  assert.equal(/MEMBER_APP_ORIGIN = '([^']+)'/.exec(policy)[1], originsFor('member-production').approved)
  assert.match(originsFor('staging').approved, new RegExp(/PREVIEW_ORIGIN = \/(.+)\/$/m.exec(policy)[1]))
  for (const t of ['staging', 'member-production']) {
    const { approved, disallowed } = originsFor(t)
    for (const o of ['https://splitpost.ca', 'https://www.splitpost.ca', 'https://crevant-prototype.vercel.app', 'null', 'https://evil.example']) assert.ok(disallowed.includes(o), `${t} checks ${o}`)
    assert.ok(!disallowed.includes(approved))
    assert.ok(disallowed.includes(originsFor(t === 'staging' ? 'member-production' : 'staging').approved), `${t} refuses the other environment's origin`)
  }
  for (const fn of ['avatar', 'post-media']) {
    const handler = read(`supabase/functions/${fn}/handler.ts`)
    for (const r of ROUTES[fn]) assert.ok(handler.includes(`action === '${r}'`), `${fn} has route ${r}`)
  }
})

test('the verifier\'s evidence line is exactly what the rollback check reads (round trip)', () => {
  const commit = 'a'.repeat(40)
  const build = `${commit}.${'b'.repeat(64)}`
  const line = evidenceAnnotation({ target: 'member-production', function: 'avatar', mode: 'deployed', commit }, { ref: 'membersprodtestrefab', observedBuild: build })
  const m = /^::notice title=Verified deployment::(.*)$/.exec(line)
  assert.ok(m, line)
  const entry = { ref: 'membersprodtestrefab', function: 'avatar', commit, build }
  assert.doesNotThrow(() => checkVerifyEvidence([{ title: 'Verified deployment', annotation_level: 'notice', message: m[1] }], entry, 'member-production'))
  const other = evidenceAnnotation({ target: 'member-production', function: 'avatar', mode: 'deployed', commit }, { ref: 'membersprodtestrefab', observedBuild: `${commit}.${'c'.repeat(64)}` })
  assert.throws(() => checkVerifyEvidence([{ title: 'Verified deployment', annotation_level: 'notice', message: other.split('::').pop() }], entry, 'member-production'), /observed_build/)
})

test('unit: a response our function did not produce is described safely (allowlisted code and request ids only)', () => {
  const res = (headers) => ({ headers: { get: (k) => headers[k.toLowerCase()] ?? null } })
  assert.equal(
    platformNote(res({ 'sb-request-id': '019a2b3c-4d5e-7f80-9a1b-2c3d4e5f6a7b', 'x-sb-edge-region': 'us-west-2', 'cf-ray': '8f1e2d3c4b5a6978-SEA' }), '{"code":"BOOT_ERROR","message":"Worker failed to boot: secret=abc"}'),
    'not from our function (no build stamp), platform code BOOT_ERROR, sb-request-id 019a2b3c-4d5e-7f80-9a1b-2c3d4e5f6a7b, x-sb-edge-region us-west-2, cf-ray 8f1e2d3c4b5a6978-SEA',
  )
  // Never body text, never a lower-case or long "code", never unsafe header values, never other headers.
  const note = platformNote(res({ 'sb-request-id': 'id with spaces', authorization: 'Bearer eyJ.x.y', 'set-cookie': 'a=b' }), '{"code":"Bearer eyJhbGciOi.x.y","error":"leaked token"}')
  assert.equal(note, 'not from our function (no build stamp)')
  assert.equal(platformNote(res({}), '<html>Service Unavailable eyJ.secret</html>'), 'not from our function (no build stamp)')
  assert.equal(platformNote(res({}), null), 'not from our function (no build stamp)')
})
