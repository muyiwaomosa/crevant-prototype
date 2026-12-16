// Documentation-only CI classification (scripts/ci/docs-only.mjs) and how ci.yml uses it.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { classify, parseNameStatus, mentionedOutsideComments, SKIPPABLE, ALWAYS } from './ci/docs-only.mjs'

const never = () => false
const M = (path, status = 'M') => ({ status, path })

test('only Markdown under docs/ qualifies; one other file anywhere runs the full suite', () => {
  assert.equal(classify([M('docs/a/NOTES.md')], never).docsOnly, true)
  assert.equal(classify([M('docs/a/NOTES.md', 'A'), M('docs/b/OLD.md', 'D')], never).docsOnly, true)
  for (const other of ['README.md', 'src/app/x.tsx', 'docs/a/data.json', 'docs/a/shot.png', 'docs/a/load.sql', 'docs/a/run.sh',
    'docs/a/NOTES.MD', 'docs/a/notes.mdx', 'supabase/migrations/x.sql', '.github/workflows/ci.yml', 'vercel.json', 'docsx/a.md']) {
    const r = classify([M('docs/a/NOTES.md'), M(other)], never)
    assert.equal(r.docsOnly, false, other)
    assert.match(r.reason, /not a Markdown file under docs\//)
  }
})

test('uncertain inputs run the full suite: nothing readable, renames, copies, type changes, hidden folders', () => {
  assert.equal(classify([], never).docsOnly, false)
  assert.equal(classify(undefined, never).docsOnly, false)
  for (const status of ['R', 'C', 'T', 'U', 'X', '']) assert.equal(classify([M('docs/a/NOTES.md', status)], never).docsOnly, false, status)
  assert.equal(classify([M('docs/.private/NOTES.md')], never).docsOnly, false)
})

test('policy and legal documents always run the full suite', () => {
  for (const p of ['docs/policies/TERMS.md', 'docs/a/privacy-notice.md', 'docs/legal/x.md', 'docs/a/COOKIE.md', 'docs/a/consent.md', 'docs/a/Policy-v2.md']) {
    const r = classify([M(p)], never)
    assert.equal(r.docsOnly, false, p)
    assert.match(r.reason, /policy document/)
  }
})

test('a file, its name or any folder it sits in mentioned outside docs/ runs the full suite', () => {
  const only = (needle) => (n) => n === needle
  const path = 'docs/sp-x/v1/taxonomy/TOPICS.md'
  for (const needle of [path, 'TOPICS.md', 'docs/sp-x', 'docs/sp-x/v1', 'docs/sp-x/v1/taxonomy', "'taxonomy'", '"sp-x"', '`v1`']) {
    const r = classify([M(path)], only(needle))
    assert.equal(r.docsOnly, false, needle)
    assert.ok(r.reason.includes(needle), r.reason)
  }
  assert.equal(classify([M(path)], only('docs')).docsOnly, true, 'docs/ itself is everywhere and is not a reason')
})

test('a mention on a comment line cites a document; any other line may read it', () => {
  for (const row of ['src/a.ts:3:// see docs/x/A.md', 'src/a.ts:3: * decisions (docs/x/A.md)', 'a.sql:1:-- design in docs/x/A.md',
    'ci.yml:9:  # docs/x/A.md', 'a.ts:2:/* docs/x/A.md */', 'r.md:1:<!-- docs/x/A.md -->']) {
    assert.equal(mentionedOutsideComments(row), false, row)
  }
  for (const row of ["load.mjs:4:const dir = 'docs/x'", 'run.sh:7:node load.mjs docs/x/taxonomy', 'ci.yml:9:  run: cat docs/x/A.md',
    'a.json:2:  "path": "docs/x/A.md"', 'README.md:5:See docs/x/A.md', 'odd row without a line number']) {
    assert.equal(mentionedOutsideComments(row), true, row)
  }
  assert.equal(mentionedOutsideComments('src/a.ts:3:// cited\nscripts/l.mjs:9:read("docs/x/A.md")'), true, 'one code line is enough')
})

test('git name-status rows are parsed one path per row (renames are split by --no-renames)', () => {
  assert.deepEqual(parseNameStatus('M\tdocs/a.md\nA\tdocs/b c.md\nD\tsrc/x.ts\n'), [M('docs/a.md'), M('docs/b c.md', 'A'), M('src/x.ts', 'D')])
  assert.deepEqual(parseNameStatus('R100\told.md\tnew.md'), [{ status: 'R', path: 'old.md\tnew.md' }])
})

test('the script fails closed: bad refs print docs_only=false and exit 0', () => {
  const out = execFileSync('node', ['scripts/ci/docs-only.mjs', 'no-such-ref-a', 'no-such-ref-b'], { encoding: 'utf8', env: { ...process.env, GITHUB_OUTPUT: '', GITHUB_STEP_SUMMARY: '' } })
  assert.match(out, /^docs_only=false$/m)
  assert.match(out, /classification failed/)
  const none = execFileSync('node', ['scripts/ci/docs-only.mjs'], { encoding: 'utf8', env: { ...process.env, GITHUB_OUTPUT: '', GITHUB_STEP_SUMMARY: '' } })
  assert.match(none, /^docs_only=false$/m)
})

test('in this repository: docs read by code always run everything', () => {
  // Read by scripts (taxonomy load, sample content, owner session): never skippable.
  const out = (p) => {
    const r = execFileSync('git', ['grep', '-n', '-I', '-F', '-e', p, '--', '.', ':(exclude)docs/'], { encoding: 'utf8', maxBuffer: 1 << 26 })
    return mentionedOutsideComments(r)
  }
  assert.equal(out('docs/sp-ux-002/v1.3/taxonomy'), true)
  assert.equal(out('docs/sp-act-001/content/PERSONAS.md'), true)
})

// The workflow: required check names unchanged, App and Public site always run, the four others skip only on an
// explicit docs_only == 'true' and run whenever the classifier fails or is skipped.
const ci = readFileSync(new URL('../.github/workflows/ci.yml', import.meta.url), 'utf8')
const jobBlock = (id) => {
  const start = ci.indexOf(`\n  ${id}:\n`)
  assert.ok(start > 0, id)
  const next = ci.slice(start + 1).search(/\n {2}[a-z][a-z0-9_-]*:\n/)
  return next < 0 ? ci.slice(start) : ci.slice(start, start + 1 + next)
}

test('ci.yml: App and Public site never depend on the classification', () => {
  for (const [id, name] of [['app', ALWAYS[0]], ['public-site', ALWAYS[1]]]) {
    const block = jobBlock(id)
    assert.ok(block.includes(`name: ${name}`), id)
    assert.equal(/\n {4}needs:/.test(block), false, `${id} has no needs`)
    assert.equal(/\n {4}if:/.test(block), false, `${id} has no job condition`)
  }
})

test('ci.yml: the four skippable checks keep their names and skip only on docs_only == true', () => {
  const ids = ['database', 'integration', 'production-compat', 'browser']
  ids.forEach((id, i) => {
    const block = jobBlock(id)
    assert.ok(block.includes(`name: ${SKIPPABLE[i]}`), `${id} keeps its required name`)
    assert.ok(block.includes('\n    needs: changes\n'), `${id} needs changes`)
    assert.ok(block.includes("\n    if: ${{ !cancelled() && needs.changes.outputs.docs_only != 'true' }}\n"), `${id} condition`)
  })
})

test('ci.yml: the classification job only classifies Staging pull requests and cannot fail the run', () => {
  const block = jobBlock('changes')
  assert.ok(block.includes("docs_only: ${{ steps.classify.outputs.docs_only || 'false' }}"))
  assert.ok(block.includes("if: github.event_name == 'pull_request' && github.base_ref == 'staging'"))
  assert.ok(block.includes('continue-on-error: true'))
  assert.ok(block.includes('run: node scripts/ci/docs-only.mjs HEAD^1 HEAD'))
  assert.ok(block.includes('fetch-depth: 2'))
})
