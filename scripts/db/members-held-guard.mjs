// The member Production hold guard (supabase/members-held-migrations.txt and
// supabase/members-independent-migrations.txt), read from the migration files.
// scripts/members-workflows.test.mjs runs it on the repository and on temporary
// copies with synthetic migrations (each bypass below must be refused there).
//
// Member Production receives every unheld migration. An independent migration
// is newer than some held ones but is pushed anyway, so on member Production it
// runs WITHOUT them, and, once a held migration older than it is released, BEFORE
// it (supabase db push --include-all). Staging and every fresh database run the
// full chain in version order. A pushed migration must therefore behave the same
// with or without every held migration, in either order:
//
//   R1  it redefines (creates, replaces or alters) nothing that a held migration
//       OLDER than it defines or replaces: on release, that held migration would
//       run after it on member Production and overwrite it (a held migration
//       NEWER than it may replace its objects: it runs after it everywhere);
//   R2  it uses nothing that only a held migration creates, of ANY age (a
//       PL/pgSQL body is not resolved when it is created, so a reference to an
//       object a newer held migration creates applies cleanly and fails only
//       when called on member Production): functions, tables, views, schemas,
//       sequences, types, added columns, feature switch names and values a held
//       migration adds to a shared check constraint. Names assembled from pieces
//       ('social.' || 'official_account') count; the only accepted use is
//       behind an existence check on that exact name (to_regclass,
//       to_regprocedure, to_regproc, to_regnamespace or to_regtype, "is null"
//       or "is not null") in the same function body;
//   R3  it uses no existing object that a held migration OLDER than it
//       replaces or alters, unless that pair is in REVIEWED_REDEFINITION_USES
//       with the same signature: staging tests it against the held definition,
//       member Production runs it against the earlier one;
//   R4  every shared check constraint it rewrites is rewritten by an older held
//       migration only dynamically (read with pg_get_constraintdef and widened):
//       released later, a static list would drop its values on member Production.
//
//   R5  a reviewed superseding migration (REVIEWED_SUPERSEDING_MIGRATIONS) is the one exception to R1 and R2 for
//       the objects its entry names: while it is released, every held migration it supersedes must stay held
//       (released after it on member Production, the held one would fail on an object that exists or replace a
//       definition), and every object an entry names must be one R1 or R2 would otherwise report. An object a released
//       superseding migration defines under its entries counts as released for later independent migrations (R2).
//
// A held migration released before another held one it depends on is a pushed
// migration newer than a held one, so members-subset.sh requires it to be listed
// as independent and R1 to R4 apply to it: releasing 20270104100000 without
// 20270104000000 is refused (it uses the taxonomy schema).
import { execFileSync } from 'node:child_process'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

export const stripComments = (sql) => sql.replace(/--.*$/gm, '')
// Dollar-quoted bodies, any tag ($$ or $q$).
const stripBodies = (sql) => sql.replace(/\$([a-z_]*)\$[\s\S]*?\$\1\$/gi, '')
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const NAME = '([a-z_][a-z0-9_]*(?:\\.[a-z_][a-z0-9_]*)?)'

// The objects a migration creates or replaces at top level: functions, views,
// tables and triggers, by name (unchanged rule; the specific assertions in
// scripts/members-workflows.test.mjs depend on its output).
export function definedObjects(sql) {
  const body = stripComments(sql).replace(/\$\$[\s\S]*?\$\$/g, '')
  return [...body.matchAll(/create\s+(or\s+replace\s+)?(function|view|table|trigger)\s+([a-z_][a-z0-9_]*(?:\.[a-z_][a-z0-9_]*)?)/gi)].map((m) => ({
    replace: Boolean(m[1]),
    kind: m[2].toLowerCase(),
    name: m[3].toLowerCase(),
  }))
}

// Everything a migration adds or changes, for the hold rules. Wider than
// definedObjects: "if not exists", constraint triggers, materialized views,
// schemas, sequences, types and domains, columns, statements run from DO blocks
// (execute '...'), altered functions, feature switches and check constraint values.
export function footprint(sql) {
  const code = stripComments(sql).toLowerCase()
  // DO blocks run at migration time: their quoted statements count as top level.
  const doBodies = [...code.matchAll(/\bdo\s+\$([a-z_]*)\$([\s\S]*?)\$\1\$/g)].map((m) => m[2]).join('\n')
  const top = stripBodies(code) + '\n' + doBodies.replace(/'/g, ' ')
  const creates = new Set()
  const replaces = new Set()
  for (const m of top.matchAll(new RegExp(`create\\s+(or\\s+replace\\s+)?(?:constraint\\s+)?(?:materialized\\s+)?(?:unlogged\\s+)?(function|view|table|trigger|sequence|type|domain)\\s+(?:if\\s+not\\s+exists\\s+)?${NAME}`, 'g'))) {
    ;(m[1] ? replaces : creates).add(m[3])
  }
  const schemas = new Set([...top.matchAll(/create\s+schema\s+(?:if\s+not\s+exists\s+)?([a-z_][a-z0-9_]*)/g)].map((m) => m[1]))
  const altered = new Set([...top.matchAll(new RegExp(`alter\\s+(function|view|materialized\\s+view|type|sequence)\\s+${NAME}`, 'g'))].map((m) => m[2]))
  const dropped = new Set([...top.matchAll(new RegExp(`drop\\s+(?:function|view|materialized\\s+view|table|type|sequence|trigger)\\s+(?:if\\s+exists\\s+)?${NAME}`, 'g'))].map((m) => m[1]))
  const columns = []
  for (const m of top.matchAll(new RegExp(`alter\\s+table\\s+(?:only\\s+)?(?:if\\s+exists\\s+)?${NAME}([^;]*)`, 'g'))) {
    for (const c of m[2].matchAll(/add\s+column\s+(?:if\s+not\s+exists\s+)?([a-z_][a-z0-9_]*)/g)) columns.push({ table: m[1], column: c[1] })
  }
  // Check constraints dropped or added on a table that already exists, and whether the rewrite reads the current definition.
  const constraints = new Map()
  for (const m of top.matchAll(/(?:drop|add)\s+constraint\s+(?:if\s+exists\s+)?([a-z_][a-z0-9_]*)/g)) {
    constraints.set(m[1], new RegExp(`conname\\s*=\\s*'${esc(m[1])}'`).test(code) && /pg_get_constraintdef/.test(code))
  }
  // Values the migration introduces: feature switch rows and values appended to a list it widens.
  const literals = new Set()
  for (const m of code.matchAll(/insert\s+into\s+ops\.feature_switches\s*\([^)]*\)\s*values([^;]*);/g)) {
    for (const v of m[1].matchAll(/\(\s*'([a-z_]+)'/g)) literals.add(v[1])
  }
  // (a list widened in a DO block, as 20261231900000 does; a function body building a list at run time is not one)
  for (const m of doBodies.matchAll(/\bv_[a-z_]+\s*:=\s*v_[a-z_]+\s*\|\|\s*'([a-z_]+)'::text/g)) literals.add(m[1])
  return { creates, replaces, schemas, altered, dropped, columns, constraints, literals }
}

// Existing objects an older held migration replaces that pushed migrations may still use (R3),
// each reviewed: the held definition keeps the signature (function arguments, view columns; checked)
// and differs only in ways that need that held migration's own objects, so member Production,
// without it, gives every reader the same answer. Each entry: [object, held version, reason].
// Adding an entry is a reviewed change (docs/sp-mvp-ext-001/17-HELD-RELEASE-PLAN.md section 2.3).
export const REVIEWED_REDEFINITION_USES = [
  ['social.visible_members', '20261225000000', 'the held view is the earlier one unchanged plus a union branch for social.official_account (held 20261225000000 only): without that table there is no official account and the rows are the same'],
  ['social.listed_members', '20261225000000', 'the held view is the earlier one unchanged plus a union branch for social.official_account (held 20261225000000 only): without that table the rows are the same'],
  ['ops.connections', '20261225000000', 'the held function is the 20261210000000 one with one extra condition excluding social.official_account (held only): without it nothing is excluded and the answer is the same'],
]

// Values a held migration adds to a shared check constraint that a released migration may still contain as the
// same word in another role (R2), each reviewed: the released migration never uses the word in the held
// migration's constraint, so member Production, without the held migration, behaves the same. Each entry:
// [value, released version, held version, reason]. Adding an entry is a reviewed change, like the list above.
export const REVIEWED_VALUE_USES = [
  ['feedback_recognition', '20270126000000', '20270126400000', 'in 20270126000000 the word is the name of the feature switch it adds itself to ops.feature_switches (created off); 20270126400000 adds the same word as a point action to sim.point_rules. No released migration reads or writes a point rule or ledger entry with that action'],
  ['feedback_recognition', '20270126900000', '20270126400000', 'in 20270126900000 the word only names the feature switch added by the released 20270126000000, read as ops.feature_on of that name in app_features; 20270126400000 adds the same word as a point action to sim.point_rules, which 20270126900000 never reads or writes'],
  ['feedback_recognition', '20270127100000', '20270126400000', 'in 20270127100000 the word only names the feature switch added by the released 20270126000000, read as ops.feature_on of that name in app_features; 20270126400000 adds the same word as a point action to sim.point_rules, which 20270127100000 never reads or writes'],
  ['feedback_recognition', '20270127200000', '20270126400000', 'in 20270127200000 the word only names the feature switch added by the released 20270126000000, read as ops.feature_on of that name in app_features; 20270126400000 adds the same word as a point action to sim.point_rules, which 20270127200000 never reads or writes'],
  ['feedback_recognition', '20270127300000', '20270126400000', 'in 20270127300000 the word only names the feature switch added by the released 20270126000000, read as ops.feature_on of that name in app_features; 20270126400000 adds the same word as a point action to sim.point_rules, which 20270127300000 never reads or writes'],
  ['feedback_recognition', '20270127400000', '20270126400000', 'in 20270127400000 the word only names the feature switch added by the released 20270126000000, read as ops.feature_on of that name in app_features; 20270126400000 adds the same word as a point action to sim.point_rules, which 20270127400000 never reads or writes'],  ['feedback_recognition', '20270127700000', '20270126400000', 'in 20270127700000 the word only names the feature switch added by the released 20270126000000, read as ops.feature_on of that name in app_features; 20270126400000 adds the same word as a point action to sim.point_rules, which 20270127700000 never reads or writes'],
  ['feedback_recognition', '20270127800000', '20270126400000', 'in 20270127800000 the word only names the feature switch added by the released 20270126000000, read as ops.feature_on of that name in app_features; 20270126400000 adds the same word as a point action to sim.point_rules, which 20270127800000 never reads or writes'],
  ['feedback_recognition', '20270127900000', '20270126400000', 'in 20270127900000 the word only names the feature switch added by the released 20270126000000, read as ops.feature_on of that name in app_features; 20270126400000 adds the same word as a point action to sim.point_rules, which 20270127900000 never reads or writes'],
  ['feedback_recognition', '20270128000000', '20270126400000', 'in 20270128000000 the word only names the feature switch added by the released 20270126000000, read as ops.feature_on of that name in app_features; 20270126400000 adds the same word as a point action to sim.point_rules, which 20270128000000 never reads or writes'],
  ['feedback_recognition', '20270128100000', '20270126400000', 'in 20270128100000 the word only names the feature switch added by the released 20270126000000, read as ops.feature_on of that name in app_features; 20270126400000 adds the same word as a point action to sim.point_rules, which 20270128100000 never reads or writes'],
  ['feedback_recognition', '20270128200000', '20270126400000', 'in 20270128200000 the word only names the feature switch added by the released 20270126000000, read as ops.feature_on of that name in app_features; 20270126400000 adds the same word as a point action to sim.point_rules, which 20270128200000 never reads or writes'],
  ['feedback_recognition', '20270128300000', '20270126400000', 'in 20270128300000 the word only names the feature switch added by the released 20270126000000, read as ops.feature_on of that name in app_features; 20270126400000 adds the same word as a point action to sim.point_rules, which 20270128300000 never reads or writes'],
  ['feedback_recognition', '20270128500000', '20270126400000', 'in 20270128500000 the word only names the feature switch added by the released 20270126000000, read as ops.feature_on of that name in app_features; 20270126400000 adds the same word as a point action to sim.point_rules, which 20270128500000 never reads or writes'],
  ['feedback_recognition', '20270128600000', '20270126400000', 'in 20270128600000 the word only names the feature switch added by the released 20270126000000, read as ops.feature_on of that name in app_features; 20270126400000 adds the same word as a point action to sim.point_rules, which 20270128600000 never reads or writes'],
  ['feedback_recognition', '20270129000000', '20270126400000', 'in 20270129000000 the word only names the feature switch added by the released 20270126000000, read as ops.feature_on of that name in app_features; 20270126400000 adds the same word as a point action to sim.point_rules, which 20270129000000 never reads or writes'],
  ['feedback_recognition', '20270129200000', '20270126400000', 'in 20270129200000 the word only names the feature switch added by the released 20270126000000, read as ops.feature_on of that name in app_features; 20270126400000 adds the same word as a point action to sim.point_rules, which 20270129200000 never reads or writes'],
  ['feedback_recognition', '20270129800000', '20270126400000', 'in 20270129800000 the word only names the feature switch added by the released 20270126000000, read as ops.feature_on of that name in app_features; 20270126400000 adds the same word as a point action to sim.point_rules, which 20270129800000 never reads or writes'],
  ['feedback_recognition', '20270130500000', '20270126400000', 'in 20270130500000 the word only names the feature switch added by the released 20270126000000, read as ops.feature_on of that name in app_features; 20270126400000 adds the same word as a point action to sim.point_rules, which 20270130500000 never reads or writes'],
  ['feedback_recognition', '20270131700000', '20270126400000', 'in 20270131700000 the word is read only: as a sim.points_ledger action counted when present in the counted entries of 20270126500000 (created only where they never existed), and as the name of a source category (overall) seeded as 20270130100000 seeds it; 20270126400000 adds the same word as a point action to sim.point_rules, and without it no released function writes a ledger entry with that action, so nothing is counted. 20270131700000 never reads or writes a point rule'],
  ['feedback_recognition', '20270131100000', '20270126400000', 'in 20270131100000 the word only names the feature switch added by the released 20270126000000, read as ops.feature_on of that name in app_features; 20270126400000 adds the same word as a point action to sim.point_rules, which 20270131100000 never reads or writes'],
  ['feedback_recognition', '20270131980000', '20270126400000', 'in 20270131980000 the word only names the feature switch added by the released 20270126000000, read as ops.feature_on of that name in app_features (20270131100000\'s body word for word, plus comment_photos); 20270126400000 adds the same word as a point action to sim.point_rules, which 20270131980000 never reads or writes'],
  ['feedback_recognition', '20270131990000', '20270126400000', 'in 20270131990000 the word only names the feature switch added by the released 20270126000000, read as ops.feature_on of that name in app_features (20270131980000\'s body word for word, plus push_notifications); 20270126400000 adds the same word as a point action to sim.point_rules, which 20270131990000 never reads or writes'],
  ['feedback_recognition', '20270201000000', '20270126400000', 'in 20270201000000 the word only names the feature switch added by the released 20270126000000, read as ops.feature_on of that name in app_features (20270131990000\'s body word for word, plus ad_test); 20270126400000 adds the same word as a point action to sim.point_rules, which 20270201000000 never reads or writes'],
  ['feedback_recognition', '20270202000000', '20270126400000', 'in 20270202000000 the word only names the feature switch added by the released 20270126000000, read as ops.feature_on of that name in app_features (20270201000000\'s body word for word, plus video_measurement); 20270126400000 adds the same word as a point action to sim.point_rules, which 20270202000000 never reads or writes'],
  ['feedback_recognition', '20270205000000', '20270126400000', 'in 20270205000000 the word only names the feature switch added by the released 20270126000000, read as ops.feature_on of that name in app_features (20270202000000\'s body word for word, plus ad_test_video); 20270126400000 adds the same word as a point action to sim.point_rules, which 20270205000000 never reads or writes'],
  ['feedback_recognition', '20270207000000', '20270126400000', 'in 20270207000000 the word only names the feature switch added by the released 20270126000000, read as ops.feature_on of that name in app_features (20270205000000\'s body word for word, plus creator_path and active_points); 20270126400000 adds the same word as a point action to sim.point_rules, which 20270207000000 never reads or writes'],
]

// Uses of an object only a held migration creates (R2) inside one function's body that a later released migration
// replaces, each reviewed and checked: the superseding migration is released in the same set, is the newest migration
// that defines the function, and uses the object only behind an existence guard; outside that function's body the
// released migration does not use the object at all. Applying the set in order, member Production never keeps the
// unguarded body, and the features that read it stay off until the set is applied. Each entry:
// [object, released version, held version, function, superseding version, reason]. Adding an entry is a reviewed
// change, like the lists above.
export const REVIEWED_SUPERSEDED_USES = [
  ['sim.video_attention_policy', '20270126900000', '20270126800000', 'public.app_earning_rules', '20270127600000', 'Package A reads the PTS-2 video playback limit in app_earning_rules; 20270127600000, released with it, replaces the function to read the limit only when PTS-2 exists (null without it) and leaves every other value the same'],
]

// Forward migrations that supersede held migrations on member Production (R1, R2), each reviewed. A superseding
// migration carries, copied exactly, the parts of older held migrations that member Production needs when those held
// migrations cannot be released as they are (they depend on held migrations that must not be released). Every object
// it shares with them is created only where absent, or replaced by its identical text, so on any database where the
// held migrations ran (Staging) it changes nothing; on member Production it creates them. A held migration it
// supersedes can then never be released there after it as it is: R5 refuses any release of it while the superseding
// migration is released, so releasing it later is its own reviewed change (a new forward migration, and this entry
// changed). Each entry: [superseding version, held version, the objects R1 or R2 would report, reason]. Adding an
// entry is a reviewed change, like the lists above.
export const REVIEWED_SUPERSEDING_MIGRATIONS = [
  ['20270131700000', '20270126500000', ['ops.champions_excluded', 'public.app_champions', 'public.app_champions_set_show', 'sim.champions_configure', 'sim.champions_counted_entries',
    'sim.champions_month_of', 'sim.champions_refresh', 'sim.champions_review_week', 'sim.champions_settings', 'sim.champions_totals', 'sim.champions_week_holds',
    'sim.champions_week_of', 'social.champion_preferences'],
  'v8.1 Champions for member Production (founder: "Prepare Champions", Dec 25, 2026): 20270126500000 is older than migrations member Production has, so it could only be pushed out of order, which the release workflow does not do; 20270131700000 carries it exactly (tables, and the counted entries and refresh, only where they never existed; the other functions in their identical text)'],
  ['20270131700000', '20270129400000', ['sim.champions_refresh'],
  'v8.1 Champions: 20270131700000 creates the refresh of 20270126500000 only where no refresh exists; it never replaces the one 20270129400000 writes (Staging). 20270129400000 itself needs the held, economic 20270129300000 (sim.split_journey_entries reads sim.loyalty_live_settings and sim.loyalty_live_shares), so it cannot reach member Production'],
  ['20270131700000', '20270129550000', ['champions_privacy_version_events_no_truncate', 'champions_privacy_version_events_no_update', 'ops.champions_privacy_version_events',
    'ops.champions_privacy_versions', 'ops.set_champions_privacy_versions', 'public.app_champions', 'sim.champions_board', 'sim.champions_privacy_approved'],
  'v8.1 Champions: the approved privacy notice gate and rounding (founder decisions Dec 18, 2026) for the Weekly, Monthly and All-time board, copied exactly; 20270129550000 cannot be applied without 20270129400000 (it drops two of its functions and comments on app_champions_period)'],
  ['20270131700000', '20270130000000', ['sim.champions_counted_entries', 'sim.champions_refresh'],
  'v8.1 Champions: 20270131700000 creates the counted entries and refresh of 20270126500000 only where they never existed and wraps the counted entries as 20270130100000 does; it never replaces the economic 20270130000000 definitions (Staging). Releasing 20270130000000 on member Production after it would replace the referral filter: its own reviewed change'],
  ['20270131700000', '20270130100000', ['champions_source_category_events_no_truncate', 'champions_source_category_events_no_update', 'ops.set_champions_source_category',
    'sim.champions_counted_entries', 'sim.champions_source_categories', 'sim.champions_source_category_events'],
  'v8.1 Champions: referral points on no board (founder decision Dec 18, 2026), 20270130100000 sections 1 to 3 copied exactly (tables and the rename only where absent); the rest of 20270130100000 needs 20270129400000 and 20270129550000'],
  ['20270131700000', '20270131400000', ['champions_board_fields_events_no_truncate', 'champions_board_fields_events_no_update', 'ops.champions_board_fields', 'ops.champions_board_fields_events',
    'ops.set_champions_board_fields', 'public.app_champions_opt_in', 'public.app_champions_set_show', 'sim.champions_board', 'sim.champions_opt_in_wording', 'sim.champions_row_extras',
    'social.champion_preferences.opt_in_wording'],
  'v8.1 Champions: photos, interests and the recorded opt-in wording (founder decisions Dec 25, 2026) for the Weekly, Monthly and All-time board, copied exactly; the rest of 20270131400000 rebuilds the period and category boards of held migrations'],
  ['20270131800000', '20270131200000', ['public.app_reactions_feed', 'public.app_top_reactions', 'social.reaction_media_json', 'social.reaction_rank_counted', 'social.reaction_visible_to'],
  'v8.1 reactions for member Production (v8.1 Home, released with the Champions release): 20270131200000 word for word (create became create or replace); 20270131200000 cannot be released as it is: its language sql social.reaction_rank_counted needs ops.champions_excluded when created (only the held 20270126500000 creates it; on member Production 20270131700000 does), and once 20270131700000 is applied it would be older than an applied migration'],
]

// The code without the body of one function (every "create [or replace] function <fn>(" and the dollar-quoted body after it).
export function withoutFunctionBody(code, fn) {
  return code.replace(new RegExp(`create\\s+(?:or\\s+replace\\s+)?function\\s+${esc(fn)}\\s*\\([\\s\\S]*?\\$([a-z_]*)\\$[\\s\\S]*?\\$\\1\\$`, 'g'), ' ')
}

// The code that can use an object: lower case, without comments of either kind (-- and COMMENT ON ... IS '...').
const usesCode = (sql) => stripComments(sql).toLowerCase().replace(/\bcomment\s+on\s+[^;']*?\s+is\s+'(?:[^']|'')*'\s*;/g, '')
// Names assembled from string pieces ('social.' || 'official_account') are joined before matching.
const joinPieces = (code) => code.replace(/'\s*\|\|\s*'/g, '')
// An existence check on that exact name (for a schema: on the schema or on any name in it), either way round:
// "if to_regclass('x') is not null then <use> end if" or "if to_regprocedure('x()') is null then return ...".
const guarded = (code, name, schema = false) => new RegExp(`to_reg(?:class|procedure|proc|namespace|type)\\s*\\(\\s*'${esc(name)}${schema ? '(?:\\.[a-z0-9_]+)?' : ''}(?:\\([^']*\\))?'\\s*\\)\\s*is\\s+(?:not\\s+)?null`).test(code)
// The top level and each dollar-quoted body (a function or a DO block), so a guard counts only in the body it is in.
const segments = (code) => {
  const bodies = []
  const rest = code.replace(/\$([a-z_]*)\$([\s\S]*?)\$\1\$/g, (_, t, b) => { bodies.push(b); return ' ' })
  return [rest, ...bodies]
}
/**
 * How code (comments stripped, lower case) uses a name (or, with schema, anything in that schema) without an
 * existence guard in the same body: 'plain', 'pieces' (assembled from string pieces), or null (not used, or
 * every use is guarded).
 */
export function unguardedUse(code, name, schema = false) {
  const re = schema ? new RegExp(`\\b${esc(name)}\\.[a-z_]`) : new RegExp(`\\b${esc(name)}\\b`)
  for (const seg of segments(code)) {
    const joined = joinPieces(seg)
    const plain = re.test(seg)
    if (!plain && !re.test(joined)) continue
    if (guarded(joined, name, schema)) continue
    return plain ? 'plain' : 'pieces'
  }
  return null
}

/**
 * The signature of an object's definitions in a migration: a function's arguments and result, or a view's
 * select list up to its first "from". [] when the migration defines neither.
 */
export function signatures(sql, name) {
  const code = stripBodies(stripComments(sql).toLowerCase())
  const fns = [...code.matchAll(new RegExp(`create\\s+(?:or\\s+replace\\s+)?function\\s+${esc(name)}\\s*\\(([^)]*)\\)\\s*returns\\s+([\\s\\S]*?)\\s(?:language|as|stable|immutable|volatile|security|set)\\s`, 'g'))].map((m) => `(${m[1]}) returns ${m[2]}`)
  const views = [...code.matchAll(new RegExp(`create\\s+(?:or\\s+replace\\s+)?view\\s+${esc(name)}\\s+as\\s+select\\s+([\\s\\S]*?)\\sfrom\\s`, 'g'))].map((m) => `select ${m[1]}`)
  return [...fns, ...views].map((x) => x.replace(/\s+/g, ' ').trim())
}

// The held versions, validated by members-subset.sh (which also validates the independent list, so that
// list is then read directly: one run of the script instead of two).
function lists(root) {
  const held = execFileSync('bash', [join(root, 'scripts/db/members-subset.sh'), 'held'], { encoding: 'utf8', cwd: root }).trim().split('\n').filter(Boolean)
  const independent = readFileSync(join(root, 'supabase/members-independent-migrations.txt'), 'utf8').split('\n')
    .filter((l) => /^[0-9]{14}\s/.test(l)).map((l) => l.slice(0, 14)).sort()
  return { held, independent }
}

// Why a reviewed superseded use does not hold (a string), or null when it does.
function supersededProblem({ code, n, v, fn, sv, independent, sqlOf, fp, files }) {
  if (!independent.includes(sv)) return `${sv} is not released in the same set`
  if (!(sv > v)) return `${sv} is not newer than ${v}`
  if (unguardedUse(withoutFunctionBody(code, fn), n)) return `${v} uses ${n} outside ${fn}`
  const newest = files.map((f) => f.slice(0, 14)).filter((x) => fp.get(x).creates.has(fn) || fp.get(x).replaces.has(fn)).pop()
  if (newest !== sv) return `the newest migration defining ${fn} is ${newest}, not ${sv}`
  const scode = usesCode(sqlOf.get(sv))
  if (unguardedUse(scode, n)) return `${sv} uses ${n} with no existence guard`
  return null
}

/**
 * Every hold rule problem in the repository (or copy) at root, as strings; [] when none.
 * Uses root/scripts/db/members-subset.sh for the validated held and independent lists.
 */
export function heldGuardProblems(root, { reviewed = REVIEWED_REDEFINITION_USES, reviewedValues = REVIEWED_VALUE_USES, reviewedSuperseded = REVIEWED_SUPERSEDED_USES, reviewedSuperseding = REVIEWED_SUPERSEDING_MIGRATIONS } = {}) {
  const { held, independent } = lists(root)
  const files = readdirSync(join(root, 'supabase/migrations')).filter((f) => f.endsWith('.sql')).sort()
  const sqlOf = new Map(files.map((f) => [f.slice(0, 14), readFileSync(join(root, 'supabase/migrations', f), 'utf8')]))
  const fp = new Map([...sqlOf].map(([v, s]) => [v, footprint(s)]))
  const base = files.map((f) => f.slice(0, 14)).filter((v) => !held.includes(v) && !independent.includes(v))
  // What the migrations every database has (older than every held one) create.
  const baseNames = new Set(base.flatMap((v) => [...fp.get(v).creates, ...fp.get(v).replaces, ...fp.get(v).schemas, ...fp.get(v).columns.map((c) => `${c.table}.${c.column}`)]))
  const baseText = base.map((v) => stripComments(sqlOf.get(v)).toLowerCase()).join('\n')
  const problems = []
  // R5: the reviewed superseding entries that apply (the superseding migration released) and the objects they cover.
  const superseding = reviewedSuperseding.filter(([sv]) => independent.includes(sv))
  const covered = (v, h, n) => superseding.some(([sv, hv, objs]) => sv === v && hv === h && objs.includes(n))
  const usedCover = new Set()
  // What a released superseding migration provides on member Production: each object its entries name that it defines
  // itself. A later independent migration may use those (R2) as it may use any released object.
  const provided = new Map()
  for (const [sv, , objs] of superseding) {
    const sf = fp.get(sv)
    for (const n of objs) if (sf && (sf.creates.has(n) || sf.replaces.has(n)) && !(provided.get(n) < sv)) provided.set(n, sv)
  }
  for (const v of independent) {
    const sql = sqlOf.get(v)
    const code = usesCode(sql)
    const mine = fp.get(v)
    const mineDefined = new Set([...mine.creates, ...mine.replaces, ...mine.altered, ...mine.dropped, ...mine.columns.map((c) => `${c.table}.${c.column}`)])
    for (const h of held) {
      const hf = fp.get(h)
      const older = h < v
      const hDefined = new Set([...hf.creates, ...hf.replaces, ...hf.altered, ...hf.dropped, ...hf.columns.map((c) => `${c.table}.${c.column}`)])
      // R1: redefining what an older held migration defines.
      if (older) for (const n of mineDefined) {
        if (!hDefined.has(n)) continue
        if (covered(v, h, n)) { usedCover.add(`${v} ${h} ${n}`); continue }
        problems.push(`R1 ${v} redefines ${n}, which the older held ${h} defines or replaces`)
      }
      // R2: using what only a held migration (any age) creates.
      for (const n of hf.creates) {
        if (!n.includes('.') || baseNames.has(n) || mine.creates.has(n)) continue
        if (provided.has(n) && provided.get(n) < v) continue
        const u = unguardedUse(code, n)
        if (!u) continue
        // A superseding migration's use of an object it defines itself (create or replace), reviewed (R5).
        if (covered(v, h, n) && mineDefined.has(n)) { usedCover.add(`${v} ${h} ${n}`); continue }
        const sup = reviewedSuperseded.find(([obj, uv, hv]) => obj === n && uv === v && hv === h)
        if (sup) {
          const [, , , fn, sv] = sup
          const why = supersededProblem({ code, n, v, fn, sv, independent, sqlOf, fp, files })
          if (!why) continue
          problems.push(`R2 ${v} uses ${n} with no existence guard, which only the held ${h} creates, and the reviewed superseding entry does not hold: ${why}`)
          continue
        }
        problems.push(`R2 ${v} uses ${n}${u === 'pieces' ? ' (assembled from pieces)' : ''} with no existence guard, which only the held ${h} creates`)
      }
      for (const s of hf.schemas) {
        if (baseNames.has(s) || mine.schemas.has(s)) continue
        const u = unguardedUse(code, s, true)
        if (u) problems.push(`R2 ${v} uses the schema ${s}${u === 'pieces' ? ' (assembled from pieces)' : ''} with no existence guard, which only the held ${h} creates`)
      }
      for (const { table, column } of hf.columns) {
        if (baseNames.has(`${table}.${column}`) || !baseNames.has(table)) continue
        const short = table.split('.').pop()
        if (code.includes(table) && new RegExp(`\\b${esc(column)}\\b`).test(code) && new RegExp(`(\\b${esc(short)}|\\b[a-z_][a-z0-9_]*)\\.${esc(column)}\\b|\\(\\s*[^)]*\\b${esc(column)}\\b`).test(code)) {
          problems.push(`R2 ${v} uses the column ${table}.${column}, which only the held ${h} adds`)
        }
      }
      for (const l of hf.literals) {
        if (baseText.includes(`'${l}'`)) continue
        if (reviewedValues.some(([val, uv, hv]) => val === l && uv === v && hv === h)) continue
        if (code.includes(`'${l}'`)) problems.push(`R2 ${v} uses the value '${l}', which only the held ${h} adds (a feature switch or a widened check constraint value)`)
      }
      if (!older) continue
      // R3: using an existing object an older held migration replaces or alters.
      for (const n of [...hf.replaces, ...hf.altered]) {
        if (!n.includes('.') || !baseNames.has(n) || mineDefined.has(n)) continue
        if (!new RegExp(`\\b${esc(n)}\\b`).test(code)) continue
        const ok = reviewed.find(([obj, hv]) => obj === n && hv === h)
        const baseSig = base.flatMap((b) => signatures(sqlOf.get(b), n)).pop()
        const heldSig = signatures(sqlOf.get(h), n).pop()
        if (!ok) problems.push(`R3 ${v} uses ${n}, which the older held ${h} replaces: member Production runs it against the earlier definition (review the pair, or release ${h} first)`)
        else if (baseSig === undefined || heldSig === undefined || baseSig !== heldSig) problems.push(`R3 ${v} uses ${n}, whose signature the older held ${h} changes or could not be compared (${baseSig} to ${heldSig})`)
      }
      // R4: a shared check constraint an older held migration rewrites with a static list.
      for (const [c] of mine.constraints) if (hf.constraints.has(c) && !hf.constraints.get(c)) problems.push(`R4 ${v} rewrites the constraint ${c}, which the older held ${h} rewrites statically: released later, it would drop ${v}'s values on member Production`)
    }
  }
  // R5: while a superseding migration is released, each held migration it supersedes stays held; each entry names
  // only objects R1 or R2 would report.
  for (const [sv, hv, objs] of superseding) {
    if (!held.includes(hv)) problems.push(`R5 ${sv} supersedes ${hv} on member Production, so ${hv} must stay held while ${sv} is released (releasing it is its own reviewed change)`)
    for (const n of objs) if (!usedCover.has(`${sv} ${hv} ${n}`)) problems.push(`R5 the reviewed superseding entry ${sv} ${hv} names ${n}, which R1 and R2 do not report`)
  }
  return problems
}

/**
 * The held migrations each held migration needs (it uses, without an existence guard, an object, schema
 * or value that only the other held one creates, older or newer), so it can never be released before them; two that need each
 * other are released together. Using an existing object another held migration only replaces is not
 * counted (R3 covers it).
 */
export function heldDependencies(root, { reviewedValues = REVIEWED_VALUE_USES } = {}) {
  const { held } = lists(root)
  const files = readdirSync(join(root, 'supabase/migrations')).filter((f) => f.endsWith('.sql'))
  const sqlOf = new Map(files.map((f) => [f.slice(0, 14), readFileSync(join(root, 'supabase/migrations', f), 'utf8')]))
  const out = {}
  for (const b of held) {
    const code = usesCode(sqlOf.get(b))
    out[b] = held.filter((a) => a !== b).filter((a) => {
      const f = footprint(sqlOf.get(a))
      return [...f.creates].filter((n) => n.includes('.')).some((n) => unguardedUse(code, n))
        || [...f.schemas].some((s) => unguardedUse(code, s, true))
        || [...f.literals].some((l) => code.includes(`'${l}'`) && !reviewedValues.some(([val, uv, hv]) => val === l && uv === b && hv === a))
    })
  }
  return out
}
