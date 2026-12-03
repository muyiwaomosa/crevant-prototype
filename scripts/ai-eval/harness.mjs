#!/usr/bin/env node
// The classification evaluation harness (docs/sp-mvp-ext-001/25-AI-ACTIVATION-READINESS.md).
//
//   node scripts/ai-eval/harness.mjs validate            check the set against tx-0.2 (exit 1 on any problem)
//   node scripts/ai-eval/harness.mjs run [--json]        calibrate on the calibration half, then measure the
//                                                        held-out half, with the LOCAL stand-in provider only
//   node scripts/ai-eval/harness.mjs sheet [out.csv]     write the blank labelling sheet
//   node scripts/ai-eval/harness.mjs agree a.csv b.csv   agreement between two filled sheets
//
// Nothing here calls a paid API or reads member content. The stand-in's numbers
// test the harness and the worker's rules; they say nothing about a real model.
import { writeFileSync, readFileSync } from 'node:fs'
import { stubProvider } from '../../supabase/functions/classify-posts/providers.ts'
import {
  loadTaxonomy, loadEvalSet, validateEvalSet, runEvaluation, acceptanceMetrics, calibrationTable,
  labellingSheet, readSheet, labellerAgreement,
} from './lib.mjs'

const [cmd = 'run', ...args] = process.argv.slice(2)
const tax = loadTaxonomy()
const set = loadEvalSet()
const fmt = (v) => (v === null || v === undefined ? 'n/a' : Number.isInteger(v) ? String(v) : v.toFixed(4))

if (cmd === 'validate') {
  const problems = validateEvalSet(set, tax)
  for (const p of problems) console.error(p)
  console.log(problems.length ? `${problems.length} problem(s)` : `eval set ${set.version}: 200 posts, valid against ${tax.release}`)
  process.exit(problems.length ? 1 : 0)
} else if (cmd === 'run') {
  const problems = validateEvalSet(set, tax)
  if (problems.length) { console.error(problems.join('\n')); process.exit(1) }
  const snapshotRaw = tax.snapshot()
  const cal = await runEvaluation({ posts: set.posts, snapshotRaw, provider: stubProvider, split: 'calibration' })
  const { table } = calibrationTable(cal.records, set.posts)
  const held = await runEvaluation({ posts: set.posts, snapshotRaw, provider: stubProvider, split: 'held_out', calibration: { ...table } })
  const m = acceptanceMetrics(held.records, set.posts, held.snapshot)
  if (args.includes('--json')) {
    console.log(JSON.stringify({ provider: 'stub', calibration: table, ...m }, null, 1))
  } else {
    console.log(`provider: stub (local stand-in; not a measure of any real model)\nheld-out posts: ${m.posts}`)
    for (const [k, x] of Object.entries(m.measures)) {
      console.log(`${x.pass === true ? 'PASS' : x.pass === false ? 'FAIL' : 'n/a '}  ${x.label}: ${fmt(x.value)}${x.d !== null ? ` (${fmt(x.n)} of ${x.d})` : ''}  [${k}]`)
    }
    for (const [t, x] of Object.entries(m.topic_precision_by_type)) console.log(`      topic precision, ${t}: ${fmt(x.value)} (${x.n} of ${x.d})`)
  }
} else if (cmd === 'sheet') {
  const out = args[0] ?? 'docs/sp-mvp-ext-001/ai-eval/labelling-sheet.csv'
  writeFileSync(out, labellingSheet(set.posts))
  console.log(`wrote ${out}`)
} else if (cmd === 'agree') {
  const [a, b] = args.map((f) => readSheet(readFileSync(f, 'utf8'), tax))
  for (const p of [...a.problems, ...b.problems]) console.error(p)
  console.log(JSON.stringify(labellerAgreement(a.rows, b.rows), null, 1))
} else {
  console.error('usage: harness.mjs validate | run [--json] | sheet [out.csv] | agree a.csv b.csv')
  process.exit(2)
}
