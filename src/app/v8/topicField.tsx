import { useEffect, useId, useMemo, useState } from 'react'
import { Check, ChevronRight, Search } from 'lucide-react'
import { Sheet } from '../../components/ui'
import type { LabelTopic, PostLabelOptions, Topic } from '../api'
import type { TopicCatalog } from '../api/ux13Topics'
import { useAppApi } from '../AppApiContext'
import { NO_CATEGORY, threeTopicLimit, type PostCategory } from '../content'
import { useFeaturesState } from '../onboarding'
import { topicIcon } from '../topicIcons'
import { colourStyle } from './person'
import './create.css'

/**
 * Create and Edit post (design_v3): what a post is about. One category, chosen from tiles with an icon and a colour (the
 * member's own registration choices first, never preselected), then, if wanted, a few of the more specific topics under
 * it. "See all" opens every category with one search across categories and topics, where a result says which category it
 * is in, so nobody has to know where something is filed. Saves the same PostCategory as SubjectPicker.
 */
type Category = { id: string; slug: string; label: string; colour: number; topics: LabelTopic[] }

const plain = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
/** How many categories show before "See all", and how many topics before "More". */
const QUICK = 6
const SPECIFIC = 8

/** The categories as tiles: the taxonomy's subjects, or the legacy topics where labels aren't available. */
export function categoriesOf(topics: readonly Topic[], options: PostLabelOptions | null): Category[] {
  return options
    ? options.subjects.map((s, i) => ({
        id: s.id,
        slug: s.legacySlug ?? '',
        label: s.label,
        colour: i,
        // A topic named exactly as its category says nothing more than the category does.
        topics: options.topics.filter((t) => t.subject === s.id && plain(t.label) !== plain(s.label)),
      }))
    : topics.map((t, i) => ({ id: t.slug, slug: t.slug, label: t.label, colour: i, topics: [] }))
}

/** The category a post is in now: its label, or its legacy topic. */
export function currentCategory(categories: readonly Category[], value: PostCategory): Category | null {
  return categories.find((c) => c.id === value.labels.subject) ?? categories.find((c) => value.topic !== '' && c.slug === value.topic) ?? null
}

/** The value with this category, and a topic under it when one was chosen; only topics under the category are kept. */
export function withCategory(value: PostCategory, c: Category, options: PostLabelOptions | null, topic?: string): PostCategory {
  if (!options) return { ...NO_CATEGORY, topic: c.slug }
  const kept = value.labels.topics.filter((t) => t !== topic && c.topics.some((x) => x.id === t))
  // One more than a post may carry can't happen here: choosing a topic in the search starts from it.
  return { topic: c.slug, labels: { subject: c.id, topics: topic ? [topic] : kept, purpose: value.labels.purpose } }
}

export type Found = { category: Category; topic: LabelTopic | null }

/** Search across categories and topics, by name or by the catalog's other words for them. Best matches first. */
export function findTopics(categories: readonly Category[], query: string, words: ReadonlyMap<string, readonly string[]> = new Map()): Found[] {
  const q = plain(query.trim())
  if (!q) return []
  const rank = (id: string, label: string) => {
    const l = plain(label)
    if (l.startsWith(q)) return 0
    if (l.split(/[^a-z0-9]+/).some((w) => w.startsWith(q))) return 1
    if ((words.get(id) ?? []).some((w) => plain(w).startsWith(q))) return 2
    return l.includes(q) ? 3 : null
  }
  const out: Array<Found & { rank: number }> = []
  for (const category of categories) {
    const r = rank(category.id, category.label)
    if (r !== null) out.push({ category, topic: null, rank: r })
    for (const topic of category.topics) {
      const t = rank(topic.id, topic.label)
      if (t !== null) out.push({ category, topic, rank: t + 0.5 })
    }
  }
  return out.sort((a, b) => a.rank - b.rank).map(({ category, topic }) => ({ category, topic }))
}

function CategoryTile({ category, on = false, onPick }: { category: Category; on?: boolean; onPick: () => void }) {
  const Icon = topicIcon(category.id)
  return (
    <button type="button" className="v8t-tile" style={colourStyle(category.colour)} aria-pressed={on} onClick={onPick} data-testid={`topic-tile-${category.id}`}>
      <Icon aria-hidden="true" />
      <span>{category.label}</span>
      {on && <Check className="v8t-on" aria-hidden="true" />}
    </button>
  )
}

export function V8TopicField({
  value,
  onChange,
  topics,
  options,
  ask = null,
  disabled = false,
}: {
  value: PostCategory
  onChange: (v: PostCategory) => void
  topics: readonly Topic[]
  options: PostLabelOptions | null
  /** Why Post waited: shown above the tiles. */
  ask?: React.ReactNode
  disabled?: boolean
}) {
  const api = useAppApi()
  const features = useFeaturesState()
  const headId = useId()
  const searchId = useId()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [all, setAll] = useState(false)
  const categories = useMemo(() => categoriesOf(topics, options), [topics, options])
  const current = currentCategory(categories, value)
  const limit = threeTopicLimit(api)

  // The catalog's other words for a topic ("recipes" finds Food & cooking): read once, when the search is opened.
  const catalogOn = features?.ux13Discover === true || features?.ux13MyInterests === true
  const [catalog, setCatalog] = useState<TopicCatalog | null>(null)
  useEffect(() => {
    if (!open || !catalogOn || catalog || !api.ux13Topics) return
    let live = true
    api.ux13Topics.topicCatalog().then(
      (c) => live && setCatalog(c),
      () => undefined,
    )
    return () => {
      live = false
    }
  }, [open, catalogOn, catalog, api])
  const words = useMemo(() => {
    const m = new Map<string, readonly string[]>()
    for (const i of catalog?.interests ?? []) {
      m.set(i.id, i.synonyms)
      for (const t of i.topics) m.set(t.id, t.synonyms)
    }
    return m
  }, [catalog])

  const mine = options?.suggested.subjects ?? []
  const quick = [...categories].sort((a, b) => Number(mine.includes(b.id)) - Number(mine.includes(a.id))).slice(0, QUICK)
  const found = findTopics(categories, query, words)
  const chosen = value.labels.topics.map((id) => options?.topics.find((t) => t.id === id)).filter((t): t is LabelTopic => t !== undefined)
  const full = chosen.length >= limit
  // What is chosen first (a post edited here may hold one from another category), then the member's own, then the rest.
  const first = options?.suggested.topics ?? []
  const rest = (current?.topics ?? []).filter((t) => !value.labels.topics.includes(t.id)).sort((a, b) => Number(first.includes(b.id)) - Number(first.includes(a.id)))
  const shown = all ? rest : rest.slice(0, Math.max(0, SPECIFIC - chosen.length))

  const close = () => {
    setOpen(false)
    setQuery('')
  }
  const pick = (c: Category, topic?: string) => {
    onChange(withCategory(value, c, options, topic))
    setAll(false)
    close()
  }
  const toggle = (t: LabelTopic) => {
    if (!current) return
    const on = value.labels.topics.includes(t.id)
    if (!on && full) return
    const next = on ? chosen.filter((x) => x.id !== t.id) : [...chosen, t]
    // The server reads the first topic's category as the post's: one from this category goes first, and when only
    // topics of another category are left, that category is the post's.
    next.sort((a, b) => Number(b.subject === current.id) - Number(a.subject === current.id))
    const home = next.length > 0 ? (categories.find((c) => c.id === next[0].subject) ?? current) : current
    onChange({ topic: home.slug, labels: { subject: home.id, topics: next.map((x) => x.id), purpose: value.labels.purpose } })
  }
  const Icon = current ? topicIcon(current.id) : null

  return (
    <section className="v8t" aria-labelledby={headId} data-testid="composer-topic-panel">
      <h2 id={headId} className="v8t-h">
        {current ? 'Topic' : 'What’s it about?'}
      </h2>
      {ask}
      {current && Icon ? (
        <>
          <button type="button" className="v8t-now" style={colourStyle(current.colour)} onClick={() => setOpen(true)} disabled={disabled} aria-haspopup="dialog" aria-label={`Topic: ${current.label}. Change`} data-testid="composer-topic">
            <span className="v8t-ic" aria-hidden="true">
              <Icon />
            </span>
            <b>{current.label}</b>
            <span className="v8t-change">Change</span>
          </button>
          {(chosen.length > 0 || rest.length > 0) && (
            <div role="group" aria-label={`More specific, in ${current.label}`} data-testid="topic-specific">
              <p className="v8t-p">Be more specific, if you like. Up to {limit}.</p>
              <div className="v8t-chips">
                {chosen.map((t) => (
                  <button key={t.id} type="button" className="v8t-chip" aria-pressed="true" disabled={disabled} onClick={() => toggle(t)} data-testid="topic-chip">
                    <Check aria-hidden="true" />
                    {t.label}
                  </button>
                ))}
                {shown.map((t) => (
                  <button key={t.id} type="button" className="v8t-chip" aria-pressed="false" disabled={disabled || full} onClick={() => toggle(t)} data-testid="topic-option">
                    {t.label}
                  </button>
                ))}
                {shown.length < rest.length && (
                  <button type="button" className="v8t-more" onClick={() => setAll(true)} disabled={disabled}>
                    {rest.length - shown.length} more
                  </button>
                )}
              </div>
            </div>
          )}
        </>
      ) : (
        <>
          <div role="group" aria-labelledby={headId} className="v8t-grid" data-testid="topic-quick">
            {quick.map((c) => (
              <CategoryTile key={c.id} category={c} onPick={() => !disabled && pick(c)} />
            ))}
          </div>
          <button type="button" className="v8t-all" onClick={() => setOpen(true)} disabled={disabled} aria-haspopup="dialog" data-testid="composer-topic">
            <Search aria-hidden="true" />
            Search or see all topics
            <ChevronRight aria-hidden="true" />
          </button>
        </>
      )}
      <Sheet open={open} onClose={close} title="What’s it about?" testId="topic-sheet">
        <div className="v8t-sheet">
          <div className="v8t-find">
            <Search aria-hidden="true" />
            <label htmlFor={searchId} className="sr-only">
              Search topics
            </label>
            <input
              id={searchId}
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Try recipes, football or gospel"
              autoComplete="off"
              // Drawn from inside the composer's form: Enter searches, it never posts.
              onKeyDown={(e) => e.key === 'Enter' && e.preventDefault()}
            />
          </div>
          {!query.trim() ? (
            <div role="group" aria-label="All categories" className="v8t-grid">
              {categories.map((c) => (
                <CategoryTile key={c.id} category={c} on={c.id === current?.id} onPick={() => pick(c)} />
              ))}
            </div>
          ) : found.length > 0 ? (
            <ul className="v8t-found" data-testid="topic-found">
              {found.slice(0, 20).map(({ category, topic }) => {
                const RowIcon = topicIcon(category.id)
                return (
                  <li key={topic?.id ?? category.id}>
                    <button type="button" onClick={() => pick(category, topic?.id)} style={colourStyle(category.colour)}>
                      <span className="v8t-ic" aria-hidden="true">
                        <RowIcon />
                      </span>
                      <span className="v8t-tx">
                        <b>{topic?.label ?? category.label}</b>
                        <span>{topic ? `In ${category.label}` : 'Category'}</span>
                      </span>
                    </button>
                  </li>
                )
              })}
            </ul>
          ) : (
            <p className="v8t-p" role="status">
              Nothing for “{query.trim()}”. Try another word, or clear the search to see every category.
            </p>
          )}
        </div>
      </Sheet>
    </section>
  )
}
