// SP-MVP-EXT-001 stream A (foundations): the taxonomy seed loader,
// scripts/taxonomy/load.mjs, which turns the seeds into the payload
// 20270104000000's taxonomy.load_version takes. Inline fixtures; the real
// seeds too, when docs/sp-mvp-ext-001/taxonomy is on this branch.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { spawn } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildPayload, DEFAULT_DIR, main, toSql } from './taxonomy/load.mjs'

const LOADER = fileURLToPath(new URL('./taxonomy/load.mjs', import.meta.url))

const needs = {
  kind: 'needs-matrix', release: 'tx-test', version: '0.1',
  dimensions: [{ id: 'dim.career', label: 'Career', sensitivity: 'elevated', member_prompt: 'Work and growth', explore_topics: ['top.cv'] }],
  domains: [{ id: 'dom.career.growth', dimension: 'dim.career', label: 'Growth' }],
  goals: [{ id: 'goal.career.growth.promoted', domain: 'dom.career.growth', member_label: 'Take on a bigger role', problem: 'prb.stuck', outcome: ['out.confident'], future_field: 7 }],
  problems: [{ id: 'prb.stuck', label: 'Feeling stuck', sensitivity: 'high' }],
  outcomes: [{ id: 'out.confident', label: 'Feel confident', creator_selectable: true, creator_label: 'Help people feel confident', capabilities: ['cap.interview'] }],
  capabilities: [{ id: 'cap.interview', label: 'Interviewing', topics: 'top.cv' }],
  examples: [{ id: 'ex.one', text: 'not a node' }],
}
const content = {
  kind: 'content-taxonomy', release: 'tx-test', version: '0.1',
  interests: [{ id: 'int.career', label: 'Career', legacy_slug: 'career' }],
  topics: [{ id: 'top.cv', interest: 'int.career', label: 'CVs', synonyms: ['resume', 'résumé'] },
           { id: 'top.old_cv', interest: 'int.career', label: 'Old CVs', status: 'deprecated', replaced_by: 'top.cv' }],
  intents: [{ id: 'itn.learn_grow', label: 'Learn and grow', questions: ['qst.what'], sort_order: 1 }],
  questions: [{ id: 'qst.what', prompt: 'What do you want to learn?' }],
  sharing_intents: [{ id: 'shr.teach', label: 'Teach', purposes: ['pur.teach'], asks_creator_outcomes: true }],
  purposes: [{ id: 'pur.teach', label: 'Teach' }],
  creator_backgrounds: [{ id: 'bkg.professional', label: 'Professional', related_perspective: 'per.practitioner' }],
  perspectives: [{ id: 'per.practitioner', label: 'Practitioner', evidence_required: 'Says how they know' }],
  moods: [{ id: 'mood.calm', label: 'Calm' }],
  rules: ['words, not nodes'],
}
const docs = (...d) => d.map((x, i) => ({ name: `seed${i}.json`, text: typeof x === 'string' ? x : JSON.stringify(x) }))

test('every known list becomes nodes of its kind, with parents, relations and nothing lost', () => {
  const { payload, errors, warnings } = buildPayload(docs(needs, content))
  assert.deepEqual(errors, [])
  assert.equal(payload.release, 'tx-test')
  const byId = Object.fromEntries(payload.nodes.map((n) => [n.id, n]))
  assert.deepEqual(Object.fromEntries(payload.nodes.map((n) => [n.id, n.kind])), {
    'dim.career': 'dimension', 'dom.career.growth': 'domain', 'goal.career.growth.promoted': 'focus_area', 'prb.stuck': 'problem',
    'out.confident': 'outcome', 'cap.interview': 'capability', 'int.career': 'interest', 'top.cv': 'topic', 'top.old_cv': 'topic',
    'itn.learn_grow': 'intent', 'qst.what': 'question', 'shr.teach': 'sharing_intent', 'pur.teach': 'purpose',
    'bkg.professional': 'background_type', 'per.practitioner': 'perspective',
  })
  assert.equal(byId['dom.career.growth'].parent, 'dim.career')
  assert.equal(byId['top.cv'].parent, 'int.career')
  // Fallback label and description; extra fields kept as attributes.
  assert.equal(byId['goal.career.growth.promoted'].label, 'Take on a bigger role')
  assert.equal(byId['goal.career.growth.promoted'].attributes.future_field, 7)
  assert.equal(byId['dim.career'].description, 'Work and growth')
  assert.equal(byId['qst.what'].label, 'What do you want to learn?')
  assert.deepEqual(byId['out.confident'].attributes, { creator_selectable: true, creator_label: 'Help people feel confident' })
  assert.equal(byId['shr.teach'].attributes.asks_creator_outcomes, true)
  assert.equal(byId['int.career'].legacy_slug, 'career')
  assert.deepEqual(byId['top.cv'].synonyms, ['resume', 'résumé'])
  assert.equal(byId['itn.learn_grow'].sort_order, 1)
  assert.equal(byId['prb.stuck'].sensitivity, 'high')
  // A deprecated node's replacement becomes merged_into.
  assert.equal(byId['top.old_cv'].merged_into, 'top.cv')
  assert.deepEqual(payload.mappings.map((m) => `${m.from} ${m.relation} ${m.to}`).sort(), [
    'bkg.professional relates_to per.practitioner', 'cap.interview maps_to top.cv', 'dim.career explores top.cv',
    'goal.career.growth.promoted addresses prb.stuck', 'goal.career.growth.promoted leads_to out.confident',
    'itn.learn_grow asks qst.what', 'out.confident needs cap.interview', 'shr.teach serves pur.teach',
  ])
  // Unknown lists of ids are reported and skipped, never guessed; documentation lists are silent.
  assert.deepEqual(warnings, ['seed1.json: list "moods" (1 entries) is not a known kind of node; skipped'])
  assert.equal(payload.source.files.length, 2)
  assert.match(payload.source.files[0].sha256, /^[0-9a-f]{64}$/)
})

test('refuses, listing every problem, what the database would refuse', () => {
  const bad = structuredClone(content)
  bad.topics.push({ id: 'top.cv', interest: 'int.career', label: 'Again' })
  bad.topics.push({ id: 'Top.Bad', label: 'x' })
  bad.topics.push({ id: 'top.orphan', interest: 'int.none', label: 'Orphan' })
  bad.topics.push({ id: 'top.loud', interest: 'int.career', label: 'Loud', sensitivity: 'extreme', status: 'maybe' })
  bad.topics.push({ id: 'top.slugged', interest: 'int.career', label: 'Slug', legacy_slug: 'food' })
  bad.topics.push({ id: 'top.gone', interest: 'int.career', label: 'Gone', status: 'deprecated', replaced_by: 'int.career' })
  bad.intents.push({ id: 'itn.nolabel' })
  bad.sharing_intents[0].purposes = ['pur.none']
  const { errors } = buildPayload(docs(bad, { ...needs, release: 'tx-other' }))
  for (const e of ['top.cv: duplicate id', 'bad id "Top.Bad"', 'top.orphan: parent int.none does not resolve', 'top.loud: unknown status "maybe"',
                   'top.loud: unknown sensitivity "extreme"', 'top.slugged: only an interest maps to a legacy slug',
                   'top.gone: merged into int.career, which is not a live topic', 'itn.nolabel: no label', 'shr.teach: purposes pur.none does not resolve',
                   'the seeds are of different releases: tx-other, tx-test']) {
    assert.ok(errors.some((x) => x.includes(e)), `missing error: ${e}\n${errors.join('\n')}`)
  }
  assert.deepEqual(buildPayload(docs('{not json')).errors.length, 1)
  assert.match(buildPayload(docs({ release: 'x' })).errors.join(), /no nodes found/)
  assert.match(buildPayload(docs({ dimensions: [] })).errors.join(), /no release/)
})

test('the SQL output is one load statement with the reason, safely quoted', () => {
  const { payload } = buildPayload(docs(needs, content))
  const sql = toSql(payload, 'Founder approved $taxonomy$ release')
  assert.match(sql, /^select taxonomy\.load_version\(\$taxonomy_\$\{.*\}\$taxonomy_\$::jsonb, 'sql-editor', \$taxonomy_\$Founder approved \$taxonomy\$ release\$taxonomy_\$\);\n$/s)
  const dir = mkdtempSync(join(tmpdir(), 'taxonomy-load-'))
  try {
    writeFileSync(join(dir, 'a.json'), JSON.stringify(needs))
    writeFileSync(join(dir, 'b.json'), JSON.stringify(content))
    writeFileSync(join(dir, 'notes.md'), 'ignored')
    const r = main(['--sql', '--reason', 'first load', dir])
    assert.equal(r.code, 0)
    assert.match(r.out, /'sql-editor', \$taxonomy\$first load\$taxonomy\$\);/)
    assert.match(r.err, /moods/)
    assert.equal(main(['--sql', dir]).code, 2)
    const j = main([join(dir, 'a.json'), join(dir, 'b.json')])
    assert.equal(JSON.parse(j.out).nodes.length, 15)
    writeFileSync(join(dir, 'c.json'), JSON.stringify({ release: 'tx-test', topics: [{ id: 'top.cv', interest: 'int.career', label: 'Dup' }] }))
    const e = main([dir])
    assert.equal(e.code, 1)
    assert.match(e.err, /error: top\.cv: duplicate id/)
    assert.equal(main([join(dir, 'missing')]).code, 1)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('the real seeds load without errors, when they are on this branch', { skip: !existsSync(DEFAULT_DIR) && 'docs/sp-mvp-ext-001/taxonomy is not on this branch' }, () => {
  const r = main([])
  assert.equal(r.code, 0, r.err)
  const p = JSON.parse(r.out)
  assert.ok(p.nodes.length > 0 && p.mappings.length > 0)
  for (const k of ['dimension', 'domain', 'focus_area', 'intent', 'sharing_intent', 'background_type']) assert.ok(p.nodes.some((n) => n.kind === k), k)
})

// ---- tx-0.2 (founder direction of Dec 3): explicit mappings, topic dimensions, several releases in one folder.

const v2needs = {
  kind: 'needs-matrix', release: 'tx-test2', version: '0.2',
  dimensions: [{ id: 'dim.career', label: 'Career' }, { id: 'dim.relationships', label: 'Relationships', sensitivity: 'high' }],
  domains: [{ id: 'dom.career.growth', dimension: 'dim.career', label: 'Growth' }],
  goals: [{ id: 'goal.career.growth.promoted', domain: 'dom.career.growth', member_label: 'Take on a bigger role', intention_type: 'achieve' }],
  problems: [{ id: 'prb.stuck', label: 'Feeling stuck', sensitivity: 'high' }],
  outcomes: [{ id: 'out.progress', label: 'Progress' }],
  capabilities: [{ id: 'cap.leading', label: 'Leading', transferable: true }],
  mappings: [
    { from: 'goal.career.growth.promoted', relation: 'leads_to', to: 'out.progress', strength: 'core', context: { mode: 'same_dimension' }, status: 'proposed_active', sensitivity: 'standard' },
    { from: 'out.progress', relation: 'needs', to: 'cap.leading', strength: 'core', context: { mode: 'same_dimension' }, status: 'proposed_active', sensitivity: 'standard' },
    { from: 'cap.leading', relation: 'maps_to', to: 'top.lead', strength: 'core', context: { mode: 'unconditional' }, status: 'proposed_active', sensitivity: 'standard' },
    { from: 'prb.stuck', relation: 'served_by', to: 'out.progress', strength: 'strong', context: { mode: 'same_dimension' }, status: 'pending_human_review', sensitivity: 'high', review_reason: 'high sensitivity' },
    { from: 'prb.stuck', relation: 'discussed_in', to: 'top.lead', strength: 'strong', context: { mode: 'unconditional' }, status: 'retired', sensitivity: 'high' },
  ],
  coverage_requirements: [{ area: 'Career and work', item: 'Leadership', resolves_to: ['cap.leading'] }],
}
const v2content = {
  kind: 'content-taxonomy', release: 'tx-test2', version: '0.2',
  interests: [{ id: 'int.career', label: 'Career', legacy_slug: 'career' }],
  topics: [{ id: 'top.lead', interest: 'int.career', label: 'Leadership', dimensions: ['dim.career'] }],
  purposes: [{ id: 'pur.equip', label: 'Equip', goal_eligible: true }],
  mappings: [{ from: 'top.lead', relation: 'typical_purpose', to: 'pur.equip', strength: 'core', context: { mode: 'unconditional' }, status: 'proposed_active', sensitivity: 'standard' }],
}

test('tx-0.2: a top-level mappings list is read with its strength, context and status; pending and retired are withheld', () => {
  const { payload, errors, warnings } = buildPayload(docs(v2needs, v2content))
  assert.deepEqual(errors, [])
  const keys = payload.mappings.map((m) => `${m.from} ${m.relation} ${m.to}`).sort()
  assert.deepEqual(keys, ['cap.leading maps_to top.lead', 'goal.career.growth.promoted leads_to out.progress', 'out.progress needs cap.leading',
    'top.lead in_dimension dim.career', 'top.lead typical_purpose pur.equip'])
  const need = payload.mappings.find((m) => m.relation === 'needs')
  assert.deepEqual([need.strength, need.context, need.status], ['core', { mode: 'same_dimension' }, 'proposed_active'])
  assert.deepEqual(payload.source.withheld_mappings.map((m) => `${m.from} ${m.relation} ${m.to} ${m.status}`),
    ['prb.stuck served_by out.progress pending_human_review', 'prb.stuck discussed_in top.lead retired'])
  assert.ok(warnings.some((w) => w.includes('2 mapping(s) pending human review or retired are withheld')))
  // Intention types and other new fields travel as attributes; coverage requirements are not nodes.
  assert.equal(payload.nodes.find((n) => n.id === 'goal.career.growth.promoted').attributes.intention_type, 'achieve')
  assert.ok(!warnings.some((w) => w.includes('coverage_requirements')))
})

test('tx-0.2: mappings that do not resolve or carry an unknown status are refused', () => {
  const bad = structuredClone(v2needs)
  bad.mappings.push({ from: 'cap.nope', relation: 'maps_to', to: 'top.lead', status: 'proposed_active' })
  bad.mappings.push({ from: 'cap.leading', relation: 'maps_to', to: 'top.nope', status: 'proposed_active' })
  bad.mappings.push({ from: 'cap.leading', relation: 'Maps To', to: 'top.lead' })
  bad.mappings.push({ from: 'out.progress', relation: 'needs', to: 'cap.leading', status: 'approved_maybe' })
  const { errors } = buildPayload(docs(bad, v2content))
  for (const e of ['"cap.nope" does not resolve', 'mappings top.nope does not resolve', 'bad relation "Maps To"', 'unknown status "approved_maybe"']) {
    assert.ok(errors.some((x) => x.includes(e)), `missing error: ${e}\n${errors.join('\n')}`)
  }
})

test('a folder with several releases loads the newest, or the one named; named files must still agree', () => {
  const dir = mkdtempSync(join(tmpdir(), 'taxonomy-load-'))
  try {
    writeFileSync(join(dir, 'needs-matrix.v0.1.json'), JSON.stringify(needs))
    writeFileSync(join(dir, 'content-taxonomy.v0.1.json'), JSON.stringify(content))
    writeFileSync(join(dir, 'needs-matrix.v0.2.json'), JSON.stringify({ ...v2needs, release: 'tx-test.2' }))
    writeFileSync(join(dir, 'content-taxonomy.v0.2.json'), JSON.stringify({ ...v2content, release: 'tx-test.2' }))
    const newest = main([dir])
    assert.equal(newest.code, 0, newest.err)
    assert.equal(JSON.parse(newest.out).release, 'tx-test.2')
    const named = main(['--release', 'tx-test', dir])
    assert.equal(named.code, 0, named.err)
    assert.equal(JSON.parse(named.out).release, 'tx-test')
    assert.equal(main(['--release', 'tx-none', dir]).code, 1)
    const mixed = main([join(dir, 'needs-matrix.v0.1.json'), join(dir, 'content-taxonomy.v0.2.json')])
    assert.equal(mixed.code, 1)
    assert.match(mixed.err, /different releases/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('the real tx-0.2 seeds load with their relevance mappings and without any mapping pending review', { skip: !existsSync(DEFAULT_DIR) && 'docs/sp-mvp-ext-001/taxonomy is not on this branch' }, () => {
  const r = main([])
  assert.equal(r.code, 0, r.err)
  const p = JSON.parse(r.out)
  assert.equal(p.release, 'tx-0.2')
  for (const rel of ['leads_to', 'needs', 'maps_to', 'served_by', 'discussed_in', 'explores', 'in_dimension', 'typical_purpose']) {
    assert.ok(p.mappings.some((m) => m.relation === rel), rel)
  }
  assert.ok(p.mappings.every((m) => m.status === undefined || m.status === 'proposed_active' || m.status === 'active'))
  assert.ok(p.source.withheld_mappings.length > 0 && p.source.withheld_mappings.every((m) => m.status === 'pending_human_review'))
  const old = main(['--release', 'tx-0.1'])
  assert.equal(old.code, 0, old.err)
  assert.equal(JSON.parse(old.out).release, 'tx-0.1')
})

test('an aspiration intention type (tx-0.2) is kept in attributes and validated: the four types, on goals only', () => {
  const ok = structuredClone(needs)
  ok.goals[0].intention_type = 'achieve'
  const r = buildPayload(docs(ok, content))
  assert.deepEqual(r.errors, [])
  assert.equal(r.payload.nodes.find((n) => n.id === 'goal.career.growth.promoted').attributes.intention_type, 'achieve')
  const bad = structuredClone(needs)
  bad.goals[0].intention_type = 'fix'
  bad.dimensions[0].intention_type = 'explore'
  const { errors } = buildPayload(docs(bad, content))
  assert.ok(errors.some((e) => e.includes('goal.career.growth.promoted: unknown intention type "fix"')), errors.join('\n'))
  assert.ok(errors.some((e) => e.includes('dim.career: only an aspiration (goal) has an intention type')), errors.join('\n'))
})

// The loader is run as `node scripts/taxonomy/load.mjs ... | psql` or `| pbcopy`.
// It used to end with process.exit(), which cut piped output at the
// 65,536-byte pipe buffer (the tx-0.2 payload is about 312 KB); the database's
// jsonb cast then refused the truncated text. These run it as a real child
// process with stdout piped and a payload well past that size.
const runPiped = (args) => new Promise((resolve, reject) => {
  const child = spawn(process.execPath, [LOADER, ...args], { stdio: ['ignore', 'pipe', 'pipe'] })
  const out = []
  let err = ''
  child.stdout.on('data', (c) => out.push(c))
  child.stderr.on('data', (c) => { err += c })
  child.on('error', reject)
  child.on('close', (code) => resolve({ code, out: Buffer.concat(out), err }))
})

const bigSeeds = () => {
  const dir = mkdtempSync(join(tmpdir(), 'taxonomy-pipe-'))
  const big = structuredClone(content)
  for (let i = 0; i < 1500; i++) {
    big.topics.push({ id: `top.filler_${i}`, interest: 'int.career', label: `Filler topic ${i}`, description: 'x'.repeat(120) })
  }
  writeFileSync(join(dir, 'needs.json'), JSON.stringify(needs))
  writeFileSync(join(dir, 'content.json'), JSON.stringify(big))
  return dir
}

test('piped stdout carries the whole payload (JSON), not the first 65,536 bytes', async () => {
  const dir = bigSeeds()
  try {
    const r = await runPiped([dir])
    assert.equal(r.code, 0, r.err)
    const expected = main([dir])
    assert.ok(Buffer.byteLength(expected.out) > 4 * 65536, 'fixture is large enough to overflow a pipe buffer')
    assert.equal(r.out.length, Buffer.byteLength(expected.out))
    const payload = JSON.parse(r.out.toString('utf8'))
    assert.equal(payload.nodes.length, JSON.parse(expected.out).nodes.length)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('piped stdout carries the whole SQL statement (--sql), not the first 65,536 bytes', async () => {
  const dir = bigSeeds()
  try {
    const r = await runPiped(['--sql', '--reason', 'pipe test', dir])
    assert.equal(r.code, 0, r.err)
    const expected = main(['--sql', '--reason', 'pipe test', dir])
    assert.equal(r.out.length, Buffer.byteLength(expected.out))
    const sql = r.out.toString('utf8')
    assert.ok(sql.endsWith("$taxonomy$);\n"), 'the statement is complete')
    const json = sql.slice(sql.indexOf('$taxonomy$') + '$taxonomy$'.length, sql.indexOf('$taxonomy$::jsonb'))
    assert.ok(JSON.parse(json).nodes.length > 1500)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('a refusal still exits 1 through a pipe, with the reasons on stderr', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'taxonomy-pipe-'))
  try {
    writeFileSync(join(dir, 'bad.json'), '{ not json')
    const r = await runPiped([dir])
    assert.equal(r.code, 1)
    assert.equal(r.out.length, 0)
    assert.match(r.err, /not valid JSON/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('the real seeds arrive whole through a pipe', { skip: !existsSync(DEFAULT_DIR) }, async () => {
  const r = await runPiped([DEFAULT_DIR])
  assert.equal(r.code, 0, r.err)
  assert.equal(r.out.length, Buffer.byteLength(main([DEFAULT_DIR]).out))
  assert.ok(JSON.parse(r.out.toString('utf8')).nodes.length > 0)
})
