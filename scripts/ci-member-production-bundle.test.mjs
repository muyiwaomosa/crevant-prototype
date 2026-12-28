// The CI App job's member Production bundle step: the build and checks Vercel runs for member Production
// (scripts/build.mjs, member app plan, VERCEL_ENV=production), run on every pull request and push, with no secret.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync, spawnSync } from 'node:child_process'
import { planBuild, stepEnv } from './build.mjs'
import { checkSupabaseTarget } from './check-supabase-target.mjs'
import { loadProjectRefs } from './supabase-projects.mjs'
import { VERCEL_PROJECTS } from './vercel-project.mjs'

const root = new URL('..', import.meta.url).pathname
const ci = readFileSync(join(root, '.github/workflows/ci.yml'), 'utf8')
const NAME = 'The member Production bundle (Production-mode build and bundle check)'

const appJob = () => {
  const start = ci.indexOf('\n  app:\n')
  assert.ok(start > 0, 'the app job')
  const next = ci.slice(start + 1).search(/\n {2}[a-z][a-z0-9_-]*:\n/)
  return next < 0 ? ci.slice(start) : ci.slice(start, start + 1 + next)
}
const step = () => {
  const job = appJob()
  const at = job.indexOf(`      - name: ${NAME}\n`)
  assert.ok(at > 0, 'the step is in the App job')
  const rest = job.slice(at + 1)
  const end = rest.search(/\n {6}(- |# )/)
  return end < 0 ? rest : rest.slice(0, end + 1)
}
const env = () => Object.fromEntries([...step().matchAll(/^ {10}([A-Z_]+): (.+)$/gm)].map(([, k, v]) => [k, v.replace(/^'(.*)'$/, '$1')]))
const runLines = () => step().split('\n        run: |\n')[1]?.split('\n').map((l) => l.trim()).filter(Boolean) ?? assert.fail('run block')

test('ci.yml: the step runs in the App job, which runs on every pull request (staging and main) and push, never skipped', () => {
  assert.match(ci, /\non:\n {2}pull_request:\n {2}push:\n {4}branches: \[main\]\n/)
  const job = appJob()
  assert.equal(/\n {4}(needs|if):/.test(job), false, 'the App job has no needs and no condition (docs_only never skips it)')
  assert.equal(/\n {8}if:/.test(step()), false, 'the step has no condition')
  assert.equal(/continue-on-error/.test(step()), false, 'a failure fails the job')
  // After the local build, before the secret scan of dist.
  const order = ['      - run: npm run build\n', `      - name: ${NAME}\n`, '      - run: npm run check:secrets\n'].map((s) => job.indexOf(s))
  assert.ok(order.every((i) => i > 0) && order[0] < order[1] && order[1] < order[2], order.join(','))
})

test('ci.yml: the step builds exactly as Vercel does for member Production', () => {
  const e = env()
  const refs = loadProjectRefs()
  assert.deepEqual(Object.keys(e).sort(), ['CREVANT_BUILD_MODE', 'CREVANT_MEMBER_APP_BUILD', 'VERCEL_ENV', 'VERCEL_PROJECT_ID', 'VITE_SUPABASE_PUBLISHABLE_KEY', 'VITE_SUPABASE_URL'])
  assert.equal(e.VERCEL_ENV, 'production')
  assert.equal(e.VERCEL_PROJECT_ID, VERCEL_PROJECTS.memberApp.projectId)
  assert.equal(e.VITE_SUPABASE_URL, `https://${refs.memberProduction}.supabase.co`)
  // The build mode variables are the ones scripts/build.mjs sets for that plan.
  const plan = planBuild(e)
  assert.equal(plan.memberApp, true)
  assert.equal(plan.target, 'production')
  const se = stepEnv(plan, {})
  assert.equal(e.CREVANT_BUILD_MODE, se.CREVANT_BUILD_MODE)
  assert.equal(e.CREVANT_MEMBER_APP_BUILD, se.CREVANT_MEMBER_APP_BUILD)
  // Every step of that plan, into its own directory, except the provenance guard (founder approval, a Git build of
  // main: not true of a pull request) and tsc -b (npm run typecheck, earlier in the job).
  const dir = 'dist-member-production'
  const expected = plan.steps
    .filter(([cmd, script]) => script !== 'scripts/guard-build-target.mjs' && !(cmd === 'npx' && script === 'tsc'))
    .map((s) => s.join(' ')
      .replace(/^npx vite build$/, `npx vite build --outDir ${dir} --emptyOutDir`)
      .replace(/^node scripts\/check-member-app-bundle\.mjs dist$/, `node scripts/check-member-app-bundle.mjs ${dir}`)
      .replace(/^scripts\/check-bundle-secrets\.sh$/, `npm run check:secrets -- ${dir}`))
  assert.deepEqual(runLines(), ['set -euo pipefail', ...expected])
  assert.deepEqual(expected, [
    'node scripts/check-supabase-target.mjs',
    `npx vite build --outDir ${dir} --emptyOutDir`,
    `node scripts/check-member-app-bundle.mjs ${dir}`,
    `npm run check:secrets -- ${dir}`,
  ])
  // npm run check:secrets is scripts/check-bundle-secrets.sh (the plan's step), given the directory.
  assert.equal(JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).scripts['check:secrets'], 'scripts/check-bundle-secrets.sh')
  assert.match(readFileSync(join(root, '.gitignore'), 'utf8'), /^dist-member-production$/m)
})

test('ci.yml: the step uses no secret, only the public URL and a placeholder publishable key the settings check accepts', () => {
  const s = step()
  assert.equal(/secrets\.|\$\{\{/.test(s), false, 'no secret and no expression')
  const e = env()
  assert.match(e.VITE_SUPABASE_PUBLISHABLE_KEY, /^sb_publishable_[A-Za-z0-9_-]*placeholder[A-Za-z0-9_-]*$/)
  assert.deepEqual(checkSupabaseTarget(e).ok, true, checkSupabaseTarget(e).message)
  // The same settings pointed at staging are refused (Production never uses the staging project).
  const staging = { ...e, VITE_SUPABASE_URL: `https://${loadProjectRefs().staging}.supabase.co` }
  assert.equal(checkSupabaseTarget(staging).ok, false)
})

test('check-bundle-secrets.sh scans the directory it is given (dist by default)', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'bundle-secrets-'))
  try {
    mkdirSync(join(tmp, 'clean'))
    writeFileSync(join(tmp, 'clean', 'a.js'), 'const k = "sb_publishable_abc"')
    mkdirSync(join(tmp, 'leak'))
    writeFileSync(join(tmp, 'leak', 'a.js'), `const k = "${'sb_' + 'secret_'}abcdefghijklmnopqrstu"`)
    const run = (d) => spawnSync(join(root, 'scripts/check-bundle-secrets.sh'), [d], { encoding: 'utf8' })
    assert.equal(run(join(tmp, 'clean')).status, 0)
    const bad = run(join(tmp, 'leak'))
    assert.equal(bad.status, 1)
    assert.match(bad.stdout, /Possible secret found/)
    assert.equal(run(join(tmp, 'missing')).status, 1)
    assert.match(readFileSync(join(root, 'scripts/check-bundle-secrets.sh'), 'utf8'), /DIR="\$\{1:-dist\}"/)
    assert.equal(execFileSync('bash', ['-n', join(root, 'scripts/check-bundle-secrets.sh')], { encoding: 'utf8' }), '')
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }
})
