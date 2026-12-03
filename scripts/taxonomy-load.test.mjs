// SP-MVP-EXT-001 stream A (foundations): the taxonomy seed loader,
// scripts/taxonomy/load.mjs, which turns the seeds into the payload
// 20270104000000's taxonomy.load_version takes. Inline fixtures; the real
// seeds too, when docs/sp-mvp-ext-001/taxonomy is on this branch.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { buildPayload, DEFAULT_DIR, main, toSql } from './taxonomy/load.mjs'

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

// Needs Matrix v0.2 (20270108000000): intention types, mapping attributes, review.
const v02 = {
  kind: 'needs-matrix', release: 'tx-v02', version: '0.2',
  dimensions: [{ id: 'dim.career', label: 'Career' }, { id: 'dim.relationships', label: 'Relationships', sensitivity: 'high' }],
  domains: [{ id: 'dom.career.growth', dimension: 'dim.career', label: 'Growth' }],
  aspirations: [
    { id: 'goal.career.growth.promoted', domain: 'dom.career.growth', label: 'Advance my career', intention_type: 'achieve',
      problem: [{ id: 'prb.stuck', strength: 'weak' }], outcome: 'out.progress' },
    { id: 'goal.career.growth.explore', domain: 'dom.career.growth', label: 'Explore new paths', intention_type: 'explore' },
  ],
  problems: [{ id: 'prb.stuck', label: 'Feeling stuck' }, { id: 'prb.conflict', label: 'Conflict', sensitivity: 'high' }],
  outcomes: [{ id: 'out.progress', label: 'Progress' }],
  capabilities: [{ id: 'cap.lead', label: 'Leading' }],
  mappings: [
    { from: 'out.progress', relation: 'needs', to: 'cap.lead', strength: 'strong', context: { requires_any: ['dim.career'], note: 'Career only' } },
    { from: 'goal.career.growth.explore', relation: 'addresses', to: 'prb.conflict', review_status: 'proposed_active' },
    { from: 'cap.lead', relation: 'relates_to', to: 'out.progress', review_status: 'active' },
    { from: 'cap.lead', relation: 'relates_to', to: 'out.progress', review_status: 'active' },
  ],
}

test('v0.2: intention types on aspirations, mapping attributes, never a seed-made review', () => {
  const { payload, errors, warnings } = buildPayload(docs(v02))
  assert.deepEqual(errors, [])
  const byId = Object.fromEntries(payload.nodes.map((n) => [n.id, n]))
  assert.equal(byId['goal.career.growth.promoted'].kind, 'focus_area')
  assert.equal(byId['goal.career.growth.promoted'].intention_type, 'achieve')
  assert.equal(byId['goal.career.growth.promoted'].attributes.intention_type, undefined)
  assert.equal('intention_type' in byId['dim.career'], false)
  const m = Object.fromEntries(payload.mappings.map((x) => [`${x.from} ${x.relation} ${x.to}`, x]))
  assert.deepEqual(m['goal.career.growth.promoted addresses prb.stuck'], { from: 'goal.career.growth.promoted', relation: 'addresses', to: 'prb.stuck', strength: 'weak' })
  assert.deepEqual(m['goal.career.growth.promoted leads_to out.progress'], { from: 'goal.career.growth.promoted', relation: 'leads_to', to: 'out.progress' })
  assert.deepEqual(m['out.progress needs cap.lead'].context, { requires_any: ['dim.career'], note: 'Career only' })
  assert.equal(m['goal.career.growth.explore addresses prb.conflict'].review_status, 'pending_human_review')
  assert.equal(m['cap.lead relates_to out.progress'].review_status, 'proposed_active')
  assert.equal(payload.mappings.length, 5)
  for (const w of ['cannot make a mapping active', 'high sensitivity; loaded as pending_human_review', 'given twice; loaded once']) {
    assert.ok(warnings.some((x) => x.includes(w)), `missing warning: ${w}\n${warnings.join('\n')}`)
  }
})

test('v0.2: refuses bad intention types, attributes, contexts and conflicting duplicates', () => {
  const bad = structuredClone(v02)
  bad.dimensions[0].intention_type = 'achieve'
  bad.aspirations[1].intention_type = 'fix'
  bad.mappings.push({ from: 'out.progress', relation: 'needs', to: 'cap.lead', strength: 'weak' })
  bad.mappings.push({ from: 'cap.lead', relation: 'maps_to', to: 'out.progress', strength: 'huge', review_status: 'live', colour: 'red' })
  bad.mappings.push({ from: 'cap.lead', relation: 'informs', to: 'prb.stuck', context: { when: 'always' } })
  bad.mappings.push({ from: 'cap.lead', relation: 'leads_to', to: 'prb.stuck', context: { excludes_any: ['dim.none'] } })
  bad.mappings.push({ from: 'cap.none', relation: 'maps_to', to: 'prb.stuck' })
  bad.mappings.push({ from: 'cap.lead', relation: 'Bad', to: 'prb.stuck' })
  bad.mappings.push('cap.lead')
  const { errors } = buildPayload(docs(bad))
  for (const e of ['dim.career: only an aspiration (focus area) has an intention type', 'goal.career.growth.explore: unknown intention type "fix"',
                   'out.progress needs cap.lead: given twice with different attributes', 'unknown strength "huge"', 'unknown review status "live"',
                   'unknown mapping field "colour"', 'a context is requires_any', 'context node dim.none does not resolve',
                   'from "cap.none" does not resolve', 'bad relation "Bad"', 'mappings[10]: not an object']) {
    assert.ok(errors.some((x) => x.includes(e)), `missing error: ${e}\n${errors.join('\n')}`)
  }
})

test('v0.1 seeds give the same payload as before (no v0.2 fields appear)', () => {
  const { payload } = buildPayload(docs(needs, content))
  assert.ok(payload.mappings.every((m) => Object.keys(m).join() === 'from,relation,to'))
  assert.ok(payload.nodes.every((n) => !('intention_type' in n)))
})
