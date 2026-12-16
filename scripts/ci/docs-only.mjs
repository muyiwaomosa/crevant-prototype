#!/usr/bin/env node
// Documentation-only classification for Staging pull requests (CI "changes" job).
//
// A pull request into staging counts as documentation only, and may skip the Database, Integration, Production
// compatibility and Browser checks, when EVERY changed file is a Markdown file under docs/ that nothing else in the
// repository reads. App and Public site always run. Anything uncertain runs the full suite: an empty or unreadable
// change list, any file outside docs/, anything that is not .md, a mode or type change, a policy document, or a
// Markdown file (or a folder it sits in) that code, scripts, migrations, tests or workflows mention by path or name
// anywhere other than a comment line.
//
// Usage in CI: node scripts/ci/docs-only.mjs <base-ref> <head-ref>
// Prints docs_only=true|false and reason=... (GITHUB_OUTPUT format) and never exits non-zero: on any error it says
// docs_only=false, so a broken classifier can only ever run more checks, never fewer.
import { execFileSync } from 'node:child_process'
import { appendFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

export const SKIPPABLE = [
  'Database (migrations and separation checks)',
  'Integration (real local Supabase)',
  "Production compatibility (frontend on member Production's schema)",
  'Browser (sign-in journey on local Supabase)',
]
export const ALWAYS = ['App (types, unit tests, build, secret scan)', 'Public site (site-only build and browser checks)']

const DOC = /^docs\/[^\0]+\.md$/
// Policy and legal documents always get the full suite, whether or not code reads them today.
const POLICY = /(polic|privacy|terms|legal|consent|cookie)/i

/**
 * @param {{status: string, path: string}[]} changes  git diff --name-status --no-renames rows
 * @param {(needle: string) => boolean} mentioned       true when a file outside docs/ contains needle
 * @returns {{docsOnly: boolean, reason: string}}
 */
export function classify(changes, mentioned) {
  if (!Array.isArray(changes) || changes.length === 0) return { docsOnly: false, reason: 'no changed files could be read' }
  for (const { status, path } of changes) {
    if (!['A', 'M', 'D'].includes(status)) return { docsOnly: false, reason: `${path}: change type ${status} (only added, modified or deleted files qualify)` }
    if (!DOC.test(path)) return { docsOnly: false, reason: `${path} is not a Markdown file under docs/` }
    if (path.split('/').some((p) => p.startsWith('.'))) return { docsOnly: false, reason: `${path} is in a hidden folder` }
    if (POLICY.test(path)) return { docsOnly: false, reason: `${path} looks like a policy document` }
  }
  for (const { path } of changes) {
    const parts = path.split('/')
    const name = parts[parts.length - 1]
    const needles = [path, name]
    // Every folder below docs/, as a path (docs/a, docs/a/b) and as a quoted name ('a'), so path.join('docs', 'a')
    // style reads are caught too.
    for (let i = 2; i < parts.length; i++) needles.push(parts.slice(0, i).join('/'))
    for (const dir of parts.slice(1, -1)) needles.push(`'${dir}'`, `"${dir}"`, `\`${dir}\``)
    for (const needle of needles) {
      if (mentioned(needle)) return { docsOnly: false, reason: `${path}: ${needle} is mentioned outside docs/ (it may be read by code or tests)` }
    }
  }
  return { docsOnly: true, reason: `all ${changes.length} changed file(s) are Markdown under docs/ that nothing outside docs/ reads` }
}

export function parseNameStatus(text) {
  return text.split('\n').filter(Boolean).map((line) => {
    const [status, ...rest] = line.split('\t')
    return { status: status.trim().charAt(0), path: rest.join('\t') }
  })
}

// A line that is only a comment (// /* * -- # <!--) cites a document; it cannot read one. Any other line that mentions
// the needle, in any file outside docs/, counts: code, SQL, shell, YAML values, JSON, other Markdown.
export const COMMENT = /^\s*(\/\/|\/\*|\*|--|#|<!--)/
export function mentionedOutsideComments(grepOutput) {
  return grepOutput.split('\n').filter(Boolean).some((row) => {
    const m = /^[^\0]*?:\d+:(.*)$/.exec(row) // path:line:text
    return !m || !COMMENT.test(m[1])
  })
}

function gitMentioned(needle) {
  let out
  try {
    out = execFileSync('git', ['grep', '-n', '-I', '-F', '-e', needle, '--', '.', ':(exclude)docs/'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  } catch (e) {
    if (e.status === 1) return false // no match
    throw e
  }
  return mentionedOutsideComments(out)
}

function main() {
  const [base, head] = process.argv.slice(2)
  let result
  try {
    if (!base || !head) throw new Error('base and head refs are required')
    const diff = execFileSync('git', ['diff', '--name-status', '--no-renames', base, head], { encoding: 'utf8' })
    result = classify(parseNameStatus(diff), gitMentioned)
  } catch (e) {
    result = { docsOnly: false, reason: `classification failed (${e.message.split('\n')[0]}), so every check runs` }
  }
  const reason = result.reason.replace(/[\r\n]/g, ' ')
  const out = `docs_only=${result.docsOnly}\nreason=${reason}\n`
  process.stdout.write(out)
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, out)
  if (process.env.GITHUB_STEP_SUMMARY) {
    const lines = result.docsOnly
      ? ['### Documentation-only pull request', '', `Reason: ${reason}`, '', '**Skipped** (reported as skipped, not passed by running):', ...SKIPPABLE.map((n) => `- ${n}`), '', '**Run as usual:**', ...ALWAYS.map((n) => `- ${n}`)]
      : ['### Full suite', '', `Reason: ${reason}`, '', 'Every check runs.']
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, lines.join('\n') + '\n')
  }
  console.log(result.docsOnly
    ? `::notice title=Documentation only::Skipping ${SKIPPABLE.length} checks (${SKIPPABLE.join('; ')}). ${reason}`
    : `::notice title=Full suite::${reason}`)
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main()
