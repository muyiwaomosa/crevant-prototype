import clsx from 'clsx'
import { useId, useState } from 'react'
import { ChevronDown } from 'lucide-react'
import type { CreatorProfile } from './api/creatorProfile'
import { useAppApi } from './AppApiContext'
import { useLoad } from './components'
import { usePreferencesFlow } from './makeYours'
import { POST_KINDS, kindsOf } from './preferencesModel'
import { useTopics } from './profileDetails'

/**
 * The public creator information on a profile (founder directive A, sections
 * C and E): the creator topics as chips, and "More about me". Everything here
 * comes from reads that already return only what the creator made public:
 *
 *   * app_creator_profile (the public read of the creator profile store,
 *     20270104200000): purposes and subjects only once the creator turned on
 *     "Show on my profile"; outcomes, background and the background
 *     description are held private by the database for now (20270108000000,
 *     P16 and P17), so they are empty here until a later, approved change;
 *   * app_member_creator_topics (20261211000000): what a visible member said
 *     they post about, hidden with their details.
 *
 * Never their personal interests (profile_details topics), what matters to
 * them, their priorities or anything from first run that they did not choose
 * to show. Nothing is inferred and nothing is written here.
 */

/** Chips shown before "more": a concise first selection (directive C). */
export const TOPICS_SHOWN = 3

export type PublicCreatorInfo = {
  /** Public creator subjects first, then posting topics, as Discover's People cards order them; labels only, no duplicates. */
  topics: string[]
  /** What I create: the public kinds of posts (purposes). */
  creates: string[]
  /** What shapes my perspective: public, self-described background and description (private by the database today). */
  perspective: string[]
  description: string | null
  /** What I hope to help you achieve: public outcomes (private by the database today). */
  outcomes: string[]
}

const EMPTY: PublicCreatorInfo = { topics: [], creates: [], perspective: [], description: null, outcomes: [] }

/** Turns the public reads into what the profile shows (pure, unit tested). */
export function publicCreatorInfo(profile: CreatorProfile | null | undefined, postingTopics: string[], topicLabel: (slug: string) => string | undefined): PublicCreatorInfo {
  const p = profile && profile.available ? profile : null
  const seen = new Set<string>()
  const topics: string[] = []
  const add = (label: string | null | undefined) => {
    const l = label?.trim()
    if (!l || seen.has(l.toLowerCase())) return
    seen.add(l.toLowerCase())
    topics.push(l)
  }
  for (const s of p?.subjects ?? []) if (s.kind === 'interest') add(s.label)
  for (const slug of postingTopics) add(topicLabel(slug))
  const kinds = kindsOf((p?.purposes ?? []).map((x) => x.id))
  const creates = POST_KINDS.filter((k) => kinds.includes(k.id)).map((k) => k.name)
  const perspective = (p?.background ?? []).flatMap((b) => {
    const type = b.typeLabel?.trim()
    if (!type) return []
    return [b.subjectLabel?.trim() ? `${type}: ${b.subjectLabel.trim()}` : type]
  })
  const outcomes = (p?.outcomes ?? []).flatMap((o) => (o.label?.trim() ? [o.label.trim()] : []))
  const description = p?.description?.trim() || null
  return { topics, creates, perspective, description, outcomes }
}

/** The public creator information for one member; EMPTY while loading or where nothing is public. */
export function usePublicCreatorInfo(memberId: string): PublicCreatorInfo {
  const api = useAppApi()
  const flow = usePreferencesFlow()
  const creator = !!flow?.creator
  const { topics: legacy } = useTopics()
  const shown = useLoad(
    async () => (creator && api.memberPreferences ? api.memberPreferences.creatorProfile(memberId).catch(() => null) : null),
    [creator, api, memberId],
  )
  const posting = useLoad(async () => (api.memberCreatorTopics ? api.memberCreatorTopics(memberId).catch(() => []) : []), [api, memberId])
  if (shown.data === undefined && posting.data === undefined) return EMPTY
  return publicCreatorInfo(shown.data, posting.data ?? [], (slug) => legacy?.find((t) => t.slug === slug)?.label)
}

/** The creator topics as soft chips (#E5EDE9): the first few, then a button that reveals the rest (and hides them again). */
export function CreatorTopicChips({ topics, name }: { topics: string[]; name: string }) {
  const [all, setAll] = useState(false)
  const listId = useId()
  if (topics.length === 0) return null
  const shown = all ? topics : topics.slice(0, TOPICS_SHOWN)
  const more = topics.length - TOPICS_SHOWN
  return (
    <div className="flex flex-wrap items-center gap-1.5" data-testid="profile-topics">
      <ul id={listId} className="contents" aria-label={`Topics ${name} creates content about`}>
        {shown.map((t) => (
          <li key={t} className="inline-flex min-h-7 items-center rounded-full bg-sp-topic-chip px-3 py-1 text-meta font-semibold leading-none text-sp-identity-ink">
            {t}
          </li>
        ))}
      </ul>
      {more > 0 && (
        <button
          type="button"
          aria-expanded={all}
          aria-controls={listId}
          onClick={() => setAll((a) => !a)}
          className="inline-flex min-h-7 items-center rounded-full px-2.5 py-1 text-meta font-semibold text-brand-700 underline-offset-2 hover:underline focus-visible:outline-2"
          data-testid="profile-topics-more"
        >
          {all ? 'Show fewer' : `+${more} more`}
          <span className="sr-only">{all ? ' topics' : ` ${more === 1 ? 'topic' : 'topics'}`}</span>
        </button>
      )}
    </div>
  )
}

/**
 * "More about me" (directive E): collapsed by default behind a subtle
 * chevron; when open, in order and only where public: What I create, What
 * shapes my perspective, Who I create for, What I hope to help you achieve.
 * Plain type and whitespace, no cards. Nothing at all when nothing is public.
 * "Who I create for" has no field in the creator profile yet, so it is never
 * shown (reported as deferred).
 */
export function MoreAboutMe({ info }: { info: PublicCreatorInfo }) {
  const [open, setOpen] = useState(false)
  const panelId = useId()
  const sections: Array<{ title: string; body: string[] }> = [
    { title: 'What I create', body: info.creates.length > 0 ? [info.creates.join(', ')] : [] },
    { title: 'What shapes my perspective', body: [...(info.perspective.length > 0 ? [info.perspective.join(', ')] : []), ...(info.description ? [info.description] : [])] },
    { title: 'What I hope to help you achieve', body: info.outcomes.length > 0 ? [info.outcomes.join(', ')] : [] },
  ].filter((s) => s.body.length > 0)
  if (sections.length === 0) return null
  return (
    <section className="border-t border-hairline pt-1" data-testid="profile-more-about">
      <h2 className="m-0">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={panelId}
          onClick={() => setOpen((o) => !o)}
          className="flex min-h-11 w-full items-center justify-between gap-3 text-left font-display text-body font-bold text-sp-identity-ink focus-visible:outline-2"
        >
          More about me
          <ChevronDown className={clsx('size-5 shrink-0 text-sp-identity-muted transition-transform duration-200 motion-reduce:transition-none', open && 'rotate-180')} aria-hidden="true" />
        </button>
      </h2>
      <div id={panelId} hidden={!open} className="space-y-4 pb-3 pt-1" data-testid="profile-more-about-panel">
        {sections.map((s) => (
          <div key={s.title}>
            <h3 className="text-meta font-semibold text-sp-identity-muted">{s.title}</h3>
            {s.body.map((b) => (
              <p key={b} className="mt-0.5 text-body leading-relaxed text-sp-identity-ink">
                {b}
              </p>
            ))}
          </div>
        ))}
      </div>
    </section>
  )
}
