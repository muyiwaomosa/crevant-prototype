// SP-MVP-EXT-001, 08-UX-PREVIEWS revision 3: what the onboarding flow and the
// "Make Splitpost yours" and "What you share" settings are built from. Pure
// functions over the taxonomy and the member's stored answers; no requests.
//
// "What matters to you?" has eight groups. The first, everyday life and fun,
// is the member's interests (social.topics, saved with the profile details and
// shown on the profile exactly as today). The other seven are the needs
// matrix's life areas (taxonomy dimensions), each with its domains as the
// choices: the member's private focus store (app_set_focus_areas). The
// lifestyle dimension is not repeated: everyday interests stand for it.
import type { Features, Topic } from './api'
import type { IntroductionChoice } from './api/focus'
import type { TaxonomyMapping, TaxonomyNode } from './api/taxonomy'

/** Which parts of the 08 flow are switched on. null: the BL-005 flow (a switch off, or the functions absent, as on member Production). */
export type PreferencesFlow = { creator: boolean; observedSummary: boolean; loyalty: boolean }

/** The flow, given the switches and whether the data layer has the preference calls (a stand-in data layer may not). */
export function preferencesFlowFor(f: Features | null | undefined, prefs: unknown): PreferencesFlow | null {
  return prefs && typeof prefs === 'object' && typeof (prefs as { taxonomy?: unknown }).taxonomy === 'function' ? preferencesFlow(f) : null
}

export function preferencesFlow(f: Features | null | undefined): PreferencesFlow | null {
  if (!f || f.focusAreas !== true || f.memberPreferences !== true) return null
  return { creator: f.creatorProfiles === true, observedSummary: f.creatorProfiles === true && f.observedSummaryConsent === true, loyalty: f.cliqueLoyalty === true }
}

/** The interest limit: 5 while member_preferences is off; the server's technical safeguard (taxonomy.selection_limit, 200) while it is on. */
export const LEGACY_TOPIC_LIMIT = 5
export const LIFTED_TOPIC_LIMIT = 200
export const topicLimit = (f: Features | null | undefined) => (f?.memberPreferences === true ? LIFTED_TOPIC_LIMIT : LEGACY_TOPIC_LIMIT)

/**
 * Off after on: a member who chose more than the limit while member_preferences was on keeps them. Only interests
 * added now count against the limit; keeping or removing stored ones is always allowed.
 */
export function topicLimitProblem(next: string[], stored: string[], limit: number): string | null {
  if (next.length <= limit) return null
  const added = next.filter((t) => !stored.includes(t))
  return added.length > 0 ? `Choose up to ${limit} interests. You can keep the ones you already have.` : null
}

// ---------------------------------------------------------------------------
// The optional introduction (step 2): app_set_member_introduction, never app_set_focus_intents.

export const INTRODUCTION: Array<{ id: IntroductionChoice; name: string; blurb: string }> = [
  { id: 'learn_explore', name: 'Learn and explore', blurb: 'Find posts and people about what matters to you.' },
  { id: 'connect', name: 'Connect with people', blurb: 'Keep up with people you like, old and new.' },
  { id: 'create_share', name: 'Create and share', blurb: 'Post your own photos, stories, tips or fun.' },
]

// ---------------------------------------------------------------------------
// What matters to you (step 3, Settings).

export const EVERYDAY_GROUP = 'everyday'
/** The group headings of the approved previews; any other life area keeps its taxonomy wording. */
const GROUP_HEADINGS: Record<string, string> = {
  'dim.relationships': 'Relationships and family',
  'dim.finances': 'Money',
  'dim.career': 'Work and business',
  'dim.health': 'Health and wellbeing',
  'dim.purpose_faith': 'Faith and purpose',
  'dim.personal_growth': 'Learning and ideas',
  'dim.community': 'Community',
}
/** The order of the previews. */
const GROUP_ORDER = ['dim.relationships', 'dim.finances', 'dim.career', 'dim.health', 'dim.purpose_faith', 'dim.personal_growth', 'dim.community']
/** Everyday interests stand for this life area, so it is not asked twice. */
const EVERYDAY_DIMENSION = 'dim.lifestyle'

/**
 * The express consent per sensitive life area (24-CONSENT-WORDING sections 2 and 3): the area's words in the
 * sentence and the wording version recorded with it. A sensitive area without approved wording here is not offered.
 */
export const FOCUS_CONSENT: Record<string, { words: string; textId: string }> = {
  'dim.relationships': { words: 'relationship and family', textId: 'focus-consent-relationships-v1' },
  'dim.finances': { words: 'money', textId: 'focus-consent-finances-v1' },
  'dim.health': { words: 'health', textId: 'focus-consent-health-v1' },
  'dim.purpose_faith': { words: 'faith and purpose', textId: 'focus-consent-purpose-faith-v1' },
}

export type MattersChoice = { id: string; label: string; sensitivity: TaxonomyNode['sensitivity'] }
export type MattersGroup = {
  /** 'everyday' (interests) or a dimension id. */
  id: string
  heading: string
  choices: MattersChoice[]
  /** The consent this group needs before anything in it is saved; null when none is needed. */
  consent: { words: string; textId: string } | null
}

const bySort = (a: TaxonomyNode, b: TaxonomyNode) => (a.sortOrder ?? 9999) - (b.sortOrder ?? 9999) || a.id.localeCompare(b.id)
const nodeLabel = (n: TaxonomyNode) => n.memberLabel ?? n.label

/** The eight groups: everyday interests first, then each life area with its domains ("Something else" is left out). */
export function mattersGroups(nodes: TaxonomyNode[], topics: Topic[] | null): MattersGroup[] {
  const groups: MattersGroup[] = []
  if (topics && topics.length > 0)
    groups.push({ id: EVERYDAY_GROUP, heading: 'Everyday life and fun', choices: topics.map((t) => ({ id: t.slug, label: t.label, sensitivity: 'standard' })), consent: null })
  const dims = nodes.filter((n) => n.kind === 'dimension' && n.id !== EVERYDAY_DIMENSION)
  dims.sort((a, b) => {
    const ia = GROUP_ORDER.indexOf(a.id), ib = GROUP_ORDER.indexOf(b.id)
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || bySort(a, b)
  })
  for (const d of dims) {
    const domains = nodes.filter((n) => n.kind === 'domain' && n.parent === d.id && !n.id.endsWith('.other')).sort(bySort)
    const needsConsent = d.sensitivity === 'high'
    const consent = needsConsent ? (FOCUS_CONSENT[d.id] ?? null) : null
    // A sensitive area needs approved consent wording; without it, its choices are not offered.
    const offered = domains.filter((n) => (needsConsent ? consent !== null : n.sensitivity !== 'high'))
    if (offered.length === 0) continue
    groups.push({
      id: d.id,
      heading: GROUP_HEADINGS[d.id] ?? nodeLabel(d),
      choices: offered.map((n) => ({ id: n.id, label: nodeLabel(n), sensitivity: n.sensitivity })),
      consent,
    })
  }
  return groups
}

/** The life area a stored focus choice belongs to. */
export function groupOf(groups: MattersGroup[], id: string): MattersGroup | undefined {
  return groups.find((g) => g.id !== EVERYDAY_GROUP && g.choices.some((c) => c.id === id))
}

/**
 * The focus areas to save: every chosen domain, except those in a sensitive area without consent ("Not saved until
 * ticked"). Priorities only on what is saved, at most three.
 */
export function focusToSave(groups: MattersGroup[], chosen: string[], consented: string[], priorities: string[]): Array<{ id: string; priority: boolean }> {
  const out: Array<{ id: string; priority: boolean }> = []
  for (const id of chosen) {
    const g = groupOf(groups, id)
    if (!g) continue
    if (g.consent && !consented.includes(g.id)) continue
    out.push({ id, priority: false })
  }
  let n = 0
  for (const c of out) if (priorities.includes(c.id) && n < MAX_PRIORITIES) (c.priority = true), n++
  return out
}

/** "Right now": at most three current priorities (taxonomy.selection_limit('priorities')). */
export const MAX_PRIORITIES = 3

// ---------------------------------------------------------------------------
// What you share (steps 5 and 6, Settings).

/**
 * The kinds of posts as the previews word them, each standing for the taxonomy purposes it covers (08 open wording
 * question 2: asking questions folded into Start conversations, informing into Teach and educate; founder-approved onboarding wording).
 */
export const POST_KINDS: Array<{ id: string; name: string; blurb: string; purposes: string[] }> = [
  { id: 'teach', name: 'Teach and educate', blurb: 'Tips, how-tos, explainers and updates', purposes: ['pur.educate', 'pur.equip'] },
  { id: 'inspire', name: 'Inspire and encourage', blurb: 'Stories and words that lift people up', purposes: ['pur.inspire'] },
  { id: 'life', name: 'Share my life', blurb: 'Moments, milestones and celebrations', purposes: ['pur.express'] },
  { id: 'entertain', name: 'Entertain', blurb: 'Comedy, music, art and fun', purposes: ['pur.entertain'] },
  { id: 'conversations', name: 'Start conversations', blurb: 'Questions, opinions and discussion', purposes: ['pur.connect', 'pur.ask'] },
]

/** The kinds offered: only those whose purposes the active taxonomy has. */
export function postKinds(nodes: TaxonomyNode[]) {
  const have = new Set(nodes.filter((n) => n.kind === 'purpose').map((n) => n.id))
  return POST_KINDS.map((k) => ({ ...k, purposes: k.purposes.filter((p) => have.has(p)) })).filter((k) => k.purposes.length > 0)
}

/** The kinds a stored set of purpose ids shows as chosen. */
export function kindsOf(purposeIds: string[]): string[] {
  return POST_KINDS.filter((k) => k.purposes.some((p) => purposeIds.includes(p))).map((k) => k.id)
}

/** The purpose ids to save for the chosen kinds. */
export function purposesOf(kinds: string[], nodes: TaxonomyNode[]): string[] {
  return postKinds(nodes).filter((k) => kinds.includes(k.id)).flatMap((k) => k.purposes)
}

/** The subjects offered: the taxonomy's interests. */
export function subjectChoices(nodes: TaxonomyNode[]): MattersChoice[] {
  return nodes.filter((n) => n.kind === 'interest').sort(bySort).map((n) => ({ id: n.id, label: nodeLabel(n), sensitivity: n.sensitivity }))
}

/** Specialties under one subject: its topics. */
export function specialtiesOf(nodes: TaxonomyNode[], subject: string): MattersChoice[] {
  return nodes.filter((n) => n.kind === 'topic' && n.parent === subject).sort(bySort).map((n) => ({ id: n.id, label: nodeLabel(n), sensitivity: n.sensitivity }))
}

/**
 * Subjects started from what matters (no double picking): the subjects whose interest the member chose in step 3.
 * Only standard ones are pre-ticked; elevated and high ones are offered unticked, because subjects can be shown on a
 * profile (content taxonomy creator_subject_rules).
 */
export function prefilledSubjects(nodes: TaxonomyNode[], interestSlugs: string[]): string[] {
  return nodes.filter((n) => n.kind === 'interest' && n.legacySlug && interestSlugs.includes(n.legacySlug) && n.sensitivity === 'standard').map((n) => n.id)
}

/** Background types offered: those that need no consent wording (Faith and values waits for approved wording, 24 section 5). */
export function backgroundChoices(nodes: TaxonomyNode[]): MattersChoice[] {
  return nodes.filter((n) => n.kind === 'background_type' && n.sensitivity !== 'high').sort(bySort).map((n) => ({ id: n.id, label: nodeLabel(n), sensitivity: n.sensitivity }))
}

/** What you hope people take away: the outcomes. */
export function outcomeChoices(nodes: TaxonomyNode[]): MattersChoice[] {
  return nodes.filter((n) => n.kind === 'outcome').sort(bySort).map((n) => ({ id: n.id, label: nodeLabel(n), sensitivity: n.sensitivity }))
}

/** The P18 wording versions (24-CONSENT-WORDING section 1), one per use. */
export const OBSERVED_WORDING = { recommendation_signal: 'observed-signal-v1', public_display: 'observed-display-v1' } as const

/** The later prompt for background (00o10): after the third post. Illustrative. */
export const LATER_PROMPT_AFTER_POSTS = 3

// ---------------------------------------------------------------------------
// First run's optional "What matters to you right now?" (onboarding correction).

/**
 * The life areas, those related to the interests just chosen first: a life area explores taxonomy topics
 * (needs matrix `explores`), and a topic belongs to an interest that maps to a social.topics slug. Nothing is hidden;
 * without mappings (or interests) the order is unchanged.
 */
export function relevantGroupsFirst(groups: MattersGroup[], nodes: TaxonomyNode[], mappings: TaxonomyMapping[], interestSlugs: string[]): MattersGroup[] {
  if (interestSlugs.length === 0 || mappings.length === 0) return groups
  const byId = new Map(nodes.map((n) => [n.id, n]))
  const interestOf = (id: string): TaxonomyNode | undefined => {
    let n = byId.get(id)
    for (let i = 0; n && n.kind !== 'interest' && i < 4; i++) n = n.parent ? byId.get(n.parent) : undefined
    return n?.kind === 'interest' ? n : undefined
  }
  const relevant = new Set(
    mappings
      .filter((m) => m.relation === 'explores')
      .filter((m) => {
        const slug = interestOf(m.to)?.legacySlug
        return !!slug && interestSlugs.includes(slug)
      })
      .map((m) => m.from),
  )
  if (relevant.size === 0) return groups
  return [...groups.filter((g) => relevant.has(g.id)), ...groups.filter((g) => !relevant.has(g.id))]
}
