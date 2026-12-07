// SP-MVP-EXT-001 stream A (foundations): the member focus store is private
// (20270104100000). In the database, check 060 fails if any function, view or
// policy outside the store's own functions reads it. This is the same rule
// for the code: no app screen (Home, Discover, ads, creator insights,
// profiles) and no Edge Function (classification included) may call the focus
// functions or name the focus schema. Only the focus api module may, and the
// member's own preference screens approved in 08-UX-PREVIEWS revision 3.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'

const ROOT = join(import.meta.dirname, '..')
const ALLOWED = new Set(['src/app/api/focus.ts', 'src/app/api/foundations.ts', 'src/app/api/foundations.test.ts',
  // 20270108000000 (stream A2): the optional introduction lives in the focus store.
  'src/app/api/preferences.ts', 'src/app/api/preferences.test.ts',
  // The approved member screens (08-UX-PREVIEWS revision 3): the member's own onboarding and Settings › Make
  // Splitpost yours, shown only while focus_areas and member_preferences are on. Own data only; never Home,
  // Discover ranking, ads, insights or anyone else's profile.
  'src/app/api/memberPreferences.ts', 'src/app/preferencesModel.ts', 'src/app/memberSetup.tsx', 'src/app/makeYours.tsx',
  'src/app/memberSetup.test.tsx',
  // SP-ACT-001 R1.10: the onboarding questions moved out of first run and are asked in context. The prompts read
  // only the member's own answers (is an introduction or a focus selection there yet?) to decide whether to ask;
  // they never rank, filter or show anything from the store. Same switches as the onboarding they replace.
  'src/app/progressive.tsx',
  // Onboarding correction (founder-approved): first run asks what brings you and what matters to you right now again,
  // after the welcome screens and the name, with the same switches and the same member-scoped calls as Settings.
  // Own answers only; it never ranks, filters or shows anything from the store to anyone else.
  'src/app/firstRun.tsx'])
const RPCS = ['app_my_focus', 'app_set_focus_intents', 'app_set_focus_areas', 'app_remove_focus_area', 'app_grant_focus_consent',
  'app_withdraw_focus_consent', 'app_clear_my_focus', 'app_set_focus_paused', 'app_set_member_introduction']
const CLIENT = ['fetchMyFocus', 'setFocusIntents', 'setFocusAreas', 'removeFocusArea', 'grantFocusConsent', 'withdrawFocusConsent', 'clearMyFocus',
  'setFocusPaused', 'toMyFocus', 'setMemberIntroduction']
const FORBIDDEN = new RegExp(`\\b(${[...RPCS, ...CLIENT].join('|')})\\b|\\bfocus\\.member_|\\.schema\\(\\s*['"\`]focus['"\`]|api/focus['"]`)

function files(dir) {
  const out = []
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (name === 'node_modules' || name.startsWith('.')) continue
    if (statSync(p).isDirectory()) out.push(...files(p))
    else if (/\.(ts|tsx|js|mjs|cjs)$/.test(name)) out.push(p)
  }
  return out
}

export function readers(roots = ['src', 'supabase/functions', 'e2e']) {
  const found = []
  for (const r of roots) {
    let list
    try { list = files(join(ROOT, r)) } catch { continue }
    for (const f of list) {
      const rel = relative(ROOT, f)
      if (ALLOWED.has(rel)) continue
      const text = readFileSync(f, 'utf8')
      if (FORBIDDEN.test(text)) found.push(rel)
    }
  }
  return found
}

test('nothing in the app or the Edge Functions reads the private focus store, except its own api module', () => {
  assert.deepEqual(readers(), [])
})

test('the rule catches a reader (self-test)', () => {
  for (const sample of ["await client.rpc('app_my_focus')", "import { fetchMyFocus } from './api'", "client.schema('focus')",
                        "select node_id from focus.member_selections", "import { setFocusAreas } from '../api/focus'"]) {
    assert.ok(FORBIDDEN.test(sample), sample)
  }
  for (const sample of ['pageFocus()', "useFocus('x')", 'focusAreas: []', 'app_taxonomy', 'onFocus={x}', "new Event('focus')", 'setFocus((f) => f)']) assert.ok(!FORBIDDEN.test(sample), sample)
})

// SP-ACT-001 R1.10 follow-up: the in-context prompts are on the list above only to read the member's own answers.
// They reach the store through the member-scoped preferences API (app_my_focus, app_my_creator_profile and
// app_set_member_introduction act on the signed-in member only), never a database call or client of their own.
test('the in-context prompts use only the member-scoped preferences calls', () => {
  const src = readFileSync(join(ROOT, 'src/app/progressive.tsx'), 'utf8')
  assert.ok(!/\.rpc\(|\.from\(|\.schema\(|supabase|getSupabase/.test(src), 'no database call of its own')
  assert.ok(!/^import (?!type )[^\n]*api\/focus['"]/m.test(src), 'types only from the focus api module')
  const calls = [...new Set([...src.matchAll(/\bprefs\.(\w+)\(/g)].map((m) => m[1]))].sort()
  assert.deepEqual(calls, ['myCreatorProfile', 'myFocus', 'setIntroduction'])
})

// Onboarding correction: first run saves what brings you and what matters with the member-scoped preferences calls
// Settings uses, and nothing else.
test('first run uses only the member-scoped preferences calls', () => {
  const src = readFileSync(join(ROOT, 'src/app/firstRun.tsx'), 'utf8')
  assert.ok(!/\.rpc\(|\.from\(|\.schema\(|supabase|getSupabase/.test(src), 'no database call of its own')
  assert.ok(!/^import (?!type )[^\n]*api\/focus['"]/m.test(src), 'types only from the focus api module')
  const calls = [...new Set([...src.matchAll(/\bprefs\.(\w+)\(/g)].map((m) => m[1]))].sort()
  assert.deepEqual(calls, ['grantFocusConsent', 'myCreatorProfile', 'myFocus', 'saveCreatorProfile', 'setFocusAreas', 'setIntroduction', 'taxonomy'])
})
