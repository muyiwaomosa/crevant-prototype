// node --test scripts/taxonomy/validate.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { validate, loadSeeds, DEFAULT_DIR, goalMatches, topicsForGoal } from './validate.mjs'

const fresh = () => structuredClone(loadSeeds(DEFAULT_DIR))
const has = (errors, text) => assert.ok(errors.some((e) => e.includes(text)), `expected an error containing "${text}", got:\n${errors.join('\n')}`)

test('the committed seeds are valid', () => {
  const { matrix, content } = fresh()
  const { errors, counts } = validate(matrix, content)
  assert.deepEqual(errors, [])
  assert.equal(counts.dimension, 8)
  assert.ok(counts.domain >= 30 && counts.domain <= 45, `domains: ${counts.domain}`)
})

test('the eight source dimensions are present', () => {
  const { matrix } = fresh()
  assert.deepEqual(matrix.dimensions.map((d) => d.label),
    ['Relationships', 'Finances', 'Career', 'Health', 'Purpose & Faith', 'Personal Growth', 'Lifestyle', 'Community'])
})

test('every interest slug in the live database seed is kept', () => {
  const sql = readFileSync(join(DEFAULT_DIR, '..', '..', '..', 'supabase', 'migrations', '20261123000000_profile_details.sql'), 'utf8')
  const block = sql.slice(sql.indexOf('insert into social.topics'), sql.indexOf(';', sql.indexOf('insert into social.topics')))
  const slugs = [...block.matchAll(/\('([a-z_]+)',/g)].map((m) => m[1])
  assert.equal(slugs.length, 17)
  const { content } = fresh()
  const legacy = new Set(content.interests.map((i) => i.legacy_slug))
  for (const s of slugs) assert.ok(legacy.has(s), `missing legacy interest ${s}`)
})

test('active listening serves several life areas (many to many)', () => {
  const { matrix } = fresh()
  const outs = matrix.outcomes.filter((o) => o.capabilities.includes('cap.active_listening')).map((o) => o.id)
  const dims = new Set(matrix.goals.filter((g) => outs.includes(g.outcome)).map((g) => g.domain.split('.')[1]))
  for (const d of ['relationships', 'career', 'personal_growth']) assert.ok(dims.has(d), d)
})

test('detects a duplicate id', () => {
  const { matrix, content } = fresh()
  content.topics.push({ ...content.topics[0] })
  has(validate(matrix, content).errors, 'duplicate id top.marriage')
})

test('detects a mapping that does not resolve', () => {
  const { matrix, content } = fresh()
  matrix.capabilities[0].topics.push('top.nope')
  has(validate(matrix, content).errors, 'top.nope does not resolve')
})

test('detects a mapping to the wrong kind', () => {
  const { matrix, content } = fresh()
  matrix.goals[0].outcome = 'cap.active_listening'
  has(validate(matrix, content).errors, 'expected outcome')
})

test('detects an orphan topic', () => {
  const { matrix, content } = fresh()
  content.topics.push({ id: 'top.lonely', label: 'Lonely', interest: 'int.food', sensitivity: 'standard', everyday: false, status: 'active' })
  has(validate(matrix, content).errors, 'top.lonely: orphan topic')
})

test('detects a domain with no outcome', () => {
  const { matrix, content } = fresh()
  matrix.goals = matrix.goals.filter((g) => g.domain !== 'dom.relationships.dating')
  has(validate(matrix, content).errors, 'dom.relationships.dating: has no outcome')
})

test('detects a missing sensitivity flag', () => {
  const { matrix, content } = fresh()
  delete matrix.domains[0].sensitivity
  has(validate(matrix, content).errors, 'sensitivity missing')
})

test('detects a high sensitivity interest marked inferable', () => {
  const { matrix, content } = fresh()
  content.interests.find((i) => i.id === 'int.faith').inferable_today = true
  has(validate(matrix, content).errors, 'int.faith: high sensitivity interest must not be inferable')
})

test('deprecated nodes need an active replacement and are not mapped to', () => {
  const { matrix, content } = fresh()
  const t = content.topics.find((x) => x.id === 'top.saving')
  t.status = 'deprecated'
  t.replaced_by = 'cap.saving'
  const { errors } = validate(matrix, content)
  has(errors, 'replaced_by cap.saving must be an active topic')
  has(errors, 'points to deprecated top.saving')
})

test('acceptance: a member seeking promotion reaches a leadership post without the word "promotion"', () => {
  const { matrix, content } = fresh()
  const topics = topicsForGoal('goal.career.advancement.promotion', matrix)
  assert.ok(topics.includes('top.leadership'))
  const post = content.examples.find((x) => x.id === 'ex.06')
  assert.ok(!/promot/i.test(post.post))
  assert.ok(goalMatches(post, matrix).some((m) => m.outcome === 'out.career_progress'))
})

test('acceptance: birthday, anniversary and funny clip posts match no goal', () => {
  const { matrix, content } = fresh()
  for (const id of ['ex.01', 'ex.03', 'ex.05']) {
    assert.deepEqual(goalMatches(content.examples.find((x) => x.id === id), matrix), [], id)
  }
})

test('commercial and unclassified posts never match goals', () => {
  const { matrix, content } = fresh()
  assert.deepEqual(goalMatches(content.examples.find((x) => x.id === 'ex.13'), matrix), [])
  assert.deepEqual(goalMatches(content.examples.find((x) => x.id === 'ex.04'), matrix), [])
})

test('an "Other or not sure" goal reaches its dimension\'s explore topics', () => {
  const { matrix } = fresh()
  assert.deepEqual(topicsForGoal('goal.lifestyle.other.other', matrix), matrix.dimensions.find((d) => d.id === 'dim.lifestyle').explore_topics)
})

test('detects worked examples that drift from the matching rule', () => {
  const { matrix, content } = fresh()
  content.examples.find((x) => x.id === 'ex.05').derived_outcomes = ['out.career_progress']
  has(validate(matrix, content).errors, 'differ from the matching rule')
})
