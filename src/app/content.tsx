import { createContext, useCallback, useContext, useEffect, useId, useRef, useState, type ReactNode } from 'react'
import clsx from 'clsx'
import { Link } from 'react-router-dom'
import { Bookmark, Check, ChevronDown, Compass, ExternalLink, Link as LinkIcon, Pencil, PenLine, Plus, Repeat2, Search, Share as ShareIcon, X } from 'lucide-react'
import { Card, Sheet, buttonClass, isInSheet, useToast } from '../components/ui'
import { ConfirmSheet } from './confirm'
import { Message } from '../public/auth/AuthUi'
import {
  AppApiError,
  LIMITS,
  LEGACY_MAX_POST_TOPICS,
  MAX_POST_TOPICS,
  NO_LABELS,
  messageFor,
  postTopicLimit,
  type PointsScheduleItem,
  type Post,
  type LabelTopic,
  type PostLabelOptions,
  type PostLabels,
  type PostMeta,
  type Topic,
} from './api'
import { useAppApi } from './AppApiContext'
import { peekFeatures, useFeatures, useFeaturesState } from './onboarding'
import { ErrorNote } from './components'
import { useRecognize } from './recognition'
import { useConnection } from './connection'
import { PointsFloat } from './points'
import { PickChip } from './memberSetup'
import { topicIcon } from './topicIcons'
import { takePath, usePostReaction, useReactionsOn } from './reactions'
import { ReactionChooser, reactionWays } from './reactionChooser'
import { useVideoStatus } from './video'

const menuItemClass = 'flex h-10 w-full items-center gap-2 rounded-input px-3 text-left text-sm font-semibold text-ink-800 hover:bg-ink-100'

/**
 * Content (IP-4a, 20261202000000): post topics, saves, reposts and editing.
 * Card details are fetched in batches for every post on screen, like profile
 * pictures, so the post lists themselves don't change.
 */

type MetaStore = {
  get(id: string): PostMeta | undefined
  request(id: string): void
  set(id: string, change: Partial<PostMeta>): void
  /** False on a database without content (the buttons are hidden). */
  available: boolean
  version: number
}
const MetaContext = createContext<MetaStore | null>(null)

export function PostMetaProvider({ children }: { children: ReactNode }) {
  const api = useAppApi()
  const cache = useRef(new Map<string, PostMeta>())
  const queue = useRef(new Set<string>())
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [available, setAvailable] = useState(true)
  const [version, setVersion] = useState(0)
  const flush = useCallback(async () => {
    timer.current = null
    const ids = [...queue.current]
    queue.current.clear()
    try {
      const meta = await api.postMeta(ids)
      if (meta === null) {
        setAvailable(false)
        return
      }
      for (const id of ids) if (meta[id]) cache.current.set(id, meta[id])
    } catch {
      // Card details are extras: the post itself still shows.
    }
    setVersion((v) => v + 1)
  }, [api])
  const request = useCallback(
    (id: string) => {
      if (cache.current.has(id) || queue.current.has(id)) return
      queue.current.add(id)
      if (!timer.current) timer.current = setTimeout(() => void flush(), 25)
    },
    [flush],
  )
  const set = useCallback((id: string, change: Partial<PostMeta>) => {
    const prev = cache.current.get(id)
    if (prev) cache.current.set(id, { ...prev, ...change })
    setVersion((v) => v + 1)
  }, [])
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current)
  }, [])
  const store: MetaStore = { get: (id) => cache.current.get(id), request, set, available, version }
  return <MetaContext.Provider value={store}>{children}</MetaContext.Provider>
}

export function usePostMeta(id: string): { meta: PostMeta | undefined; available: boolean; set: (change: Partial<PostMeta>) => void } {
  const store = useContext(MetaContext)
  useEffect(() => {
    store?.request(id)
  }, [store, id])
  return { meta: store?.get(id), available: store?.available ?? false, set: (change) => store?.set(id, change) }
}

/**
 * Topic and "Edited" beside the time. hideTopic: the post shows its topic tags
 * under the caption instead (SP-UX-002 v1.3 S2, ux13_post_layout), so the
 * topic isn't said twice.
 */
export function PostMetaLine({ postId, hideTopic = false }: { postId: string; hideTopic?: boolean }) {
  const { meta } = usePostMeta(postId)
  const topicLabel = hideTopic ? null : meta?.topicLabel
  if (!meta || (!topicLabel && !meta.editedAt)) return null
  return (
    <>
      {topicLabel && <> · <span data-testid="post-topic">{topicLabel}</span></>}
      {meta.editedAt && <> · <span data-testid="post-edited">Edited</span></>}
    </>
  )
}

/**
 * The card's action (the preview's .act): 13px/600 muted count, a 20px icon,
 * radius 12, a 40px target; cobalt when pressed. Six actions in a familiar
 * order (Like, Comment, Repost, Share, Save, then the eye at the right), icon
 * and count only, so they fit a 320px phone; each is named for screen readers.
 */
export const actionClass =
  'inline-flex min-h-10 min-w-10 items-center justify-center gap-1 rounded-xl px-1.5 py-[9px] min-[400px]:px-2 text-meta font-semibold text-sp-muted transition-colors duration-150 ease-out hover:bg-ink-100/70 disabled:opacity-60'

/**
 * Save, in the card's action row (6.4): the icon fills and pops once, only
 * when the server has confirmed the save. Rolls back on failure.
 */
export function SaveButton({ post }: { post: Post }) {
  const api = useAppApi()
  const recognize = useRecognize()
  const { meta, available, set } = usePostMeta(post.id)
  const [busy, setBusy] = useState(false)
  const [popped, setPopped] = useState(0)
  const [error, setError] = useState<unknown>(null)
  if (!available || !meta) return null
  const saved = meta.savedByMe
  async function toggle() {
    if (busy) return
    setBusy(true)
    setError(null)
    set({ savedByMe: !saved })
    try {
      await (saved ? api.unsave(post.id) : api.save(post.id))
      if (!saved) {
        setPopped((n) => n + 1)
        void recognize({ postId: post.id, action: 'save' })
      }
    } catch (e) {
      set({ savedByMe: saved })
      setError(e)
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      {/* The float sits beside the button, not in it, so the button's visible text stays its name (WCAG 2.5.3). */}
      <span className="relative inline-flex" data-testid="save-action">
        <button
          type="button"
          disabled={busy}
          aria-pressed={saved}
          aria-label={saved ? 'Saved (tap to remove)' : 'Save'}
          title={saved ? 'Saved' : 'Save'}
          onClick={() => void toggle()}
          className={clsx(actionClass, 'relative', saved && 'text-brand-600')}
          data-testid="save-button"
        >
          {/* Icon only, as in familiar apps: the bookmark fills once saved; the name says "Saved" or "Save". */}
          <Bookmark key={popped} className={clsx('size-5', saved && 'fill-current', popped > 0 && saved && 'motion-safe:animate-pop')} aria-hidden="true" />
        </button>
        <PointsFloat target={{ postId: post.id, action: 'save' }} />
      </span>
      {error !== null && (
        <span className="sr-only" role="alert">
          {messageFor(error)}
        </span>
      )}
    </>
  )
}

/** The active topics, for the composer and the editor (null on a database without them). */
export function useTopicList(): Topic[] | null {
  const api = useAppApi()
  const [topics, setTopics] = useState<Topic[] | null>(null)
  useEffect(() => {
    let live = true
    api.topics().then(
      (t) => live && setTopics(t),
      () => live && setTopics(null),
    )
    return () => {
      live = false
    }
  }, [api])
  return topics
}

/**
 * Gives a just-published post its topic and, where the creator chose them,
 * its labels (20270117000000). The legacy topic goes first, so the subject
 * always agrees with it. A retry of the same post is fine, and so is a
 * database without labels yet: the post keeps its topic.
 */
/** How many topics a post may carry right now: 3 while ux13_three_topics is on (SP-UX-002 v1.3 S4), else 2. */
export function threeTopicLimit(api: ReturnType<typeof useAppApi>): number {
  return postTopicLimit(peekFeatures(api)?.ux13ThreeTopics)
}
export async function categorize(api: ReturnType<typeof useAppApi>, postId: string, topic: string | undefined, labels?: PostLabels) {
  if (topic) {
    try {
      await api.setPostTopic(postId, topic)
    } catch (e) {
      // Already categorized (a retried publish): nothing to do.
      if (!(e instanceof AppApiError && e.code === 'not_found')) throw e
    }
  }
  if (!labels || !hasLabels(labels)) return
  try {
    await api.setPostLabels(postId, labels, threeTopicLimit(api))
  } catch (e) {
    // Labels are optional: before the migration, or while switched off, the post stands as published.
    if (!(e instanceof AppApiError && (e.code === 'not_available' || e.code === 'post_labels_unavailable'))) throw e
  }
}

export const hasLabels = (l: PostLabels) => l.subject !== null || l.topics.length > 0 || l.purpose !== null

/** A post's category as the composer and editor hold it: the legacy topic slug and the creator labels. */
export type PostCategory = { topic: string; labels: PostLabels }
export const NO_CATEGORY: PostCategory = { topic: '', labels: NO_LABELS }

/** The label choices (null before 20270117000000 or while switched off; the composer then offers the topics as before). */
export function usePostLabelOptions(): PostLabelOptions | null {
  const api = useAppApi()
  const [options, setOptions] = useState<PostLabelOptions | null>(null)
  useEffect(() => {
    let live = true
    api.postLabelOptions().then(
      (o) => live && setOptions(o),
      () => live && setOptions(null),
    )
    return () => {
      live = false
    }
  }, [api])
  return options
}

/** The topics a creator said they post about (registration), shown first where labels are not available. */
function useCreatorTopicSuggestions(enabled: boolean): string[] {
  const api = useAppApi()
  const [topics, setTopics] = useState<string[]>([])
  useEffect(() => {
    if (!enabled) return
    let live = true
    api.myCreatorSetup().then(
      (c) => live && setTopics(c?.postingTopics ?? []),
      () => live && setTopics([]),
    )
    return () => {
      live = false
    }
  }, [api, enabled])
  return topics
}

/** One topic in the sheet: its key, its label, the key its icon goes by and what choosing it means. */
type TopicChoice = { key: string; label: string; icon: string; pick: () => PostCategory }

const searchable = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '')

/** Whether a topic matches what was typed in the sheet's search: its name, or its key (the slug or interest id). */
export function topicMatches(choice: { key: string; label: string; synonyms?: string[] }, query: string): boolean {
  const q = searchable(query.trim())
  if (!q) return true
  return [choice.label, choice.key.replace(/^int\./, ''), ...(choice.synonyms ?? [])].some((s) => searchable(s).includes(q))
}

/**
 * The topic section of the composer and the editor (SP-UX-003 UX-03,
 * replacing the Subject chips). "What is your post about?": one topic, chosen
 * in a sheet (the creator's own registration choices first under "Your
 * topics", never preselected, then every topic in a grid); "Add tags": up to
 * two of the more specific topics under the chosen one, from the taxonomy
 * (never free text); "What are you sharing?": what the post mainly does. All
 * optional. Before 20270117000000, or while labels are switched off, the sheet
 * offers the legacy topics the same way, with no tags or purpose.
 */
export function SubjectPicker(props: SubjectPickerProps) {
  // SP-UX-002 v1.3 S4: while ux13_three_topics is on (and the creator labels are there), up to 3 topics from any
  // categories; otherwise exactly today's picker.
  const three = useFeaturesState()?.ux13ThreeTopics === true
  return three && props.options ? <ThreeTopicPicker value={props.value} onChange={props.onChange} options={props.options} describedBy={props.describedBy} /> : <LabelSubjectPicker {...props} />
}
type SubjectPickerProps = {
  value: PostCategory
  onChange: (v: PostCategory) => void
  /** The legacy topics (app_topics). */
  topics: Topic[]
  options: PostLabelOptions | null
  describedBy?: string
}

/**
 * The composer's Topics (SP-UX-002 v1.3 m05, while ux13_three_topics is on): up to 3 subcategories from any
 * categories, found by search; each category is implied ("Also listed under"), never using up a topic. The post's
 * subject is the first topic's category (what app_set_post_labels requires); the purpose stays as it was.
 */
export function ThreeTopicPicker({
  value,
  onChange,
  options,
  describedBy,
}: {
  value: PostCategory
  onChange: (v: PostCategory) => void
  options: PostLabelOptions
  describedBy?: string
}) {
  const [picker, setPicker] = useState(false)
  const [query, setQuery] = useState('')
  const inputId = useId()
  const { labels } = value
  const subjectOf = (id: string) => options.subjects.find((x) => x.id === id) ?? null
  const chosen = labels.topics.map((id) => options.topics.find((t) => t.id === id)).filter((t): t is LabelTopic => t !== undefined)
  const implied: string[] = []
  for (const t of chosen) {
    const label = subjectOf(t.subject)?.label
    if (label && !implied.includes(label)) implied.push(label)
  }
  const full = chosen.length >= MAX_POST_TOPICS
  const set = (next: LabelTopic[]) => {
    const first = next[0] ? subjectOf(next[0].subject) : null
    onChange({ topic: first?.legacySlug ?? '', labels: { subject: first?.id ?? null, topics: next.map((t) => t.id), purpose: labels.purpose } })
  }
  const q = searchable(query.trim())
  const open = options.topics.filter((t) => !labels.topics.includes(t.id))
  const offered = q
    ? open.filter((t) => searchable(t.label).includes(q) || searchable(subjectOf(t.subject)?.label ?? '').includes(q))
    : [...open].sort((a, b) => Number(options.suggested.topics.includes(b.id)) - Number(options.suggested.topics.includes(a.id)))
  const purposes = options.purposes
  return (
    <fieldset className="min-w-0 space-y-4" aria-describedby={describedBy} data-testid="subject-picker">
      <div className="flex flex-col gap-2" data-testid="post-topics">
        <div className="flex items-baseline justify-between">
          <legend className="text-body font-semibold text-ink-900">Topics</legend>
          <span className="text-xs font-medium text-ink-600">{chosen.length} of {MAX_POST_TOPICS}</span>
        </div>
        <span className="text-meta leading-[1.45] text-ink-600">Choosing a subcategory adds its category for you, without using up a topic.</span>
        <div className="flex flex-wrap gap-1.5">
          {chosen.map((t) => (
            <button
              key={t.id}
              type="button"
              aria-label={`Remove ${t.label}`}
              onClick={() => set(chosen.filter((x) => x.id !== t.id))}
              className="inline-flex min-h-[34px] items-center gap-1 rounded-full bg-sp-topic-chip pl-3 pr-2 text-meta font-semibold text-sp-secondary-text focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-300"
              data-testid="topic-chip"
            >
              {t.label}
              <X className="size-3.5" aria-hidden="true" />
            </button>
          ))}
          {!full && (
            <button
              type="button"
              aria-expanded={picker}
              onClick={() => setPicker((x) => !x)}
              className="min-h-[34px] rounded-full border border-dashed border-brand-400 bg-white px-3 text-meta font-semibold text-brand-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-300"
            >
              + Add topic
            </button>
          )}
        </div>
        {implied.length > 0 && <span className="text-xs text-ink-700">Also listed under {implied.join(' and ')}</span>}
        {full && (
          <span role="status" className="text-xs font-medium text-sp-accent-text">
            That's 3 topics, the most a post can have. Remove one to choose another.
          </span>
        )}
        {picker && !full && (
          <div className="flex flex-col gap-2 rounded-2xl border border-field-edge bg-white p-2.5" data-testid="topic-options">
            <label htmlFor={inputId} className="sr-only">
              Find a topic
            </label>
            <input
              id={inputId}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Find a topic, like Football (Soccer) or Gospel"
              className="h-10 rounded-[10px] border border-field-edge px-3 text-body"
            />
            <div className="flex flex-wrap gap-1.5">
              {offered.slice(0, 10).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    set([...chosen, t])
                    setQuery('')
                  }}
                  className="min-h-[34px] rounded-full border border-field-edge bg-paper px-3 text-meta font-medium text-ink-800"
                >
                  {t.label} <span className="text-ink-600">· {subjectOf(t.subject)?.label ?? ''}</span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
      {purposes.length > 0 && (
        <div role="group" aria-label="What are you sharing?" className="space-y-2 border-t border-hairline pt-4">
          <p className="text-body font-bold text-ink-900">What are you sharing?</p>
          <div className="flex flex-wrap gap-2">
            {purposes.map((x) => {
              const on = labels.purpose === x.id
              return (
                <PickChip key={x.id} on={on} onClick={() => onChange({ topic: value.topic, labels: { ...labels, purpose: on ? null : x.id } })}>
                  {x.label}
                </PickChip>
              )
            })}
          </div>
        </div>
      )}
    </fieldset>
  )
}

function LabelSubjectPicker({
  value,
  onChange,
  topics,
  options,
  describedBy,
}: SubjectPickerProps) {
  const legacySuggestions = useCreatorTopicSuggestions(options === null)
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [adding, setAdding] = useState(false)
  const fieldId = useId()
  const searchId = useId()
  const tagsId = useId()
  const tagListId = useId()
  const purposeId = useId()
  const { labels } = value
  let choices: TopicChoice[]
  let chosen: string | null
  let suggested: string[]
  if (options) {
    // A new topic keeps only the tags under it (none, in practice) and the purpose.
    const under = (subject: string) => labels.topics.filter((t) => options.topics.some((o) => o.id === t && o.subject === subject))
    choices = options.subjects.map((x) => ({
      key: x.id,
      label: x.label,
      icon: x.legacySlug ?? x.id,
      pick: () => ({ topic: x.legacySlug ?? '', labels: { subject: x.id, topics: under(x.id), purpose: labels.purpose } }),
    }))
    chosen = labels.subject ?? options.subjects.find((x) => x.legacySlug !== null && x.legacySlug === value.topic)?.id ?? null
    suggested = options.suggested.subjects
  } else {
    choices = topics.map((t) => ({ key: t.slug, label: t.label, icon: t.slug, pick: () => ({ topic: t.slug, labels: NO_LABELS }) }))
    chosen = value.topic || null
    suggested = legacySuggestions
  }
  const current = choices.find((c) => c.key === chosen) ?? null
  const byKey = new Map(choices.map((c) => [c.key, c]))
  const yours = suggested.map((k) => byKey.get(k)).filter((c): c is TopicChoice => c !== undefined)
  const found = choices.filter((c) => topicMatches(c, query))
  const clear = () => onChange({ topic: '', labels: { subject: null, topics: [], purpose: labels.purpose } })
  const subjectTopics = options && chosen ? options.topics.filter((t) => t.subject === chosen) : []
  const purposes = options?.purposes ?? []
  const suggestedFirst = <T extends { id: string }>(rows: T[], first: string[]) =>
    [...rows].sort((a, b) => Number(first.includes(b.id)) - Number(first.includes(a.id)))
  const tags = labels.topics.map((id) => options?.topics.find((t) => t.id === id)).filter((t): t is NonNullable<typeof t> => t !== undefined)
  const offered = suggestedFirst(subjectTopics, options?.suggested.topics ?? []).filter((t) => !labels.topics.includes(t.id))
  const full = labels.topics.length >= LEGACY_MAX_POST_TOPICS
  const setTags = (next: string[]) => {
    // The list folds away once the limit is reached; Add a tag opens it again after a removal.
    if (next.length >= LEGACY_MAX_POST_TOPICS) setAdding(false)
    onChange({ topic: value.topic, labels: { ...labels, subject: chosen, topics: next } })
  }
  const close = () => {
    setOpen(false)
    setQuery('')
  }
  const choose = (c: TopicChoice) => {
    if (c.key === chosen) return clear()
    onChange(c.pick())
    setAdding(false)
    close()
  }
  const CurrentIcon = current ? topicIcon(current.icon) : null
  const tile = (c: TopicChoice) => {
    const on = c.key === chosen
    const Icon = topicIcon(c.icon)
    return (
      <button
        key={c.key}
        type="button"
        aria-pressed={on}
        onClick={() => choose(c)}
        className={clsx(
          'relative flex min-h-[92px] min-w-0 flex-col items-start justify-between gap-2 rounded-2xl border p-3 text-left text-sm font-semibold leading-snug text-ink-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-300',
          on ? 'border-brand-700 bg-brand-50 ring-1 ring-brand-700' : 'border-ink-200 bg-white hover:border-ink-300',
        )}
      >
        <span className="grid size-10 place-items-center rounded-full bg-ink-50 text-brand-700" aria-hidden="true">
          <Icon className="size-5" />
        </span>
        <span className="min-w-0 break-words">{c.label}</span>
        {on && (
          <span className="absolute right-2 top-2 grid size-6 place-items-center rounded-full bg-brand-700 text-white" aria-hidden="true">
            <Check className="size-3.5" />
          </span>
        )}
      </button>
    )
  }
  return (
    <fieldset className="min-w-0 space-y-4" aria-describedby={describedBy} data-testid="subject-picker">
      <legend className="mb-3 text-body font-bold text-ink-900">What is your post about?</legend>
      <div className="space-y-1.5">
        <p id={fieldId} className="text-meta font-semibold text-ink-700">
          Choose a topic
        </p>
        <button
          type="button"
          aria-haspopup="dialog"
          aria-label={current ? `Choose a topic, ${current.label} chosen` : 'Choose a topic'}
          onClick={() => setOpen(true)}
          className="flex min-h-12 w-full items-center justify-between gap-2 rounded-2xl border border-ink-200 bg-white px-3 py-2 text-left hover:border-ink-300 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-300"
          data-testid="topic-field"
        >
          {current && CurrentIcon ? (
            <span className="inline-flex min-w-0 items-center gap-2 rounded-full bg-brand-50 px-3 py-1.5 text-sm font-semibold text-brand-800">
              <CurrentIcon className="size-4 shrink-0" aria-hidden="true" />
              <span className="min-w-0 truncate">{current.label}</span>
            </span>
          ) : (
            <span className="px-1 text-body text-ink-400">Choose a topic</span>
          )}
          <ChevronDown className="size-5 shrink-0 text-ink-500" aria-hidden="true" />
        </button>
      </div>
      {current && subjectTopics.length > 0 && (
        <div role="group" aria-labelledby={tagsId} className="space-y-1.5" data-testid="post-tags">
          <p id={tagsId} className="text-meta font-semibold text-ink-700">
            Add tags <span className="font-normal text-ink-500">(optional)</span>
          </p>
          <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-ink-200 bg-white p-2">
            {tags.map((t) => (
              <span key={t.id} className="inline-flex min-h-9 items-center gap-1 rounded-full bg-ink-100 pl-3 text-sm font-semibold text-ink-800" data-testid="tag-chip">
                {t.label}
                <button
                  type="button"
                  aria-label={`Remove tag ${t.label}`}
                  onClick={() => setTags(labels.topics.filter((x) => x !== t.id))}
                  className="grid size-9 place-items-center rounded-full text-ink-500 hover:bg-ink-200 hover:text-ink-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-300"
                >
                  <X className="size-4" aria-hidden="true" />
                </button>
              </span>
            ))}
            {full ? (
              <span className="px-2 text-meta text-ink-500">Up to {LEGACY_MAX_POST_TOPICS} tags</span>
            ) : (
              <button
                type="button"
                aria-expanded={adding}
                aria-controls={tagListId}
                onClick={() => setAdding((a) => !a)}
                className="inline-flex min-h-9 items-center gap-1 rounded-full px-2 text-body text-ink-500 hover:text-ink-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-300"
              >
                <Plus className="size-4" aria-hidden="true" /> Add a tag
              </button>
            )}
          </div>
          {adding && !full && offered.length > 0 && (
            <div id={tagListId} role="group" aria-label={`Tags under ${current.label}`} className="flex flex-wrap gap-2 pt-1" data-testid="tag-options">
              {offered.map((t) => (
                <PickChip key={t.id} on={false} onClick={() => setTags([...labels.topics, t.id])}>
                  {t.label}
                </PickChip>
              ))}
            </div>
          )}
        </div>
      )}
      <p className="flex items-center gap-1.5 text-meta text-ink-600">
        <Compass className="size-4 shrink-0 text-brand-600" aria-hidden="true" />
        Help the right people discover your post.
      </p>
      {purposes.length > 0 && (
        <div role="group" aria-labelledby={purposeId} className="space-y-2 border-t border-hairline pt-4">
          <p id={purposeId} className="text-body font-bold text-ink-900">
            What are you sharing?
          </p>
          <div className="flex flex-wrap gap-2">
            {suggestedFirst(purposes, options?.suggested.purposes ?? []).map((x) => {
              const on = labels.purpose === x.id
              return (
                <PickChip key={x.id} on={on} onClick={() => onChange({ topic: value.topic, labels: { ...labels, subject: chosen, purpose: on ? null : x.id } })}>
                  {x.label}
                </PickChip>
              )
            })}
          </div>
        </div>
      )}
      <Sheet
        open={open}
        onClose={close}
        title="Choose a topic"
        footer={
          <button type="button" onClick={close} className={clsx(buttonClass('primary'), 'w-full')}>
            Done
          </button>
        }
      >
        <div className="space-y-4" data-testid="topic-sheet">
          <div className="relative">
            <label htmlFor={searchId} className="sr-only">
              Search topics
            </label>
            <Search className="pointer-events-none absolute left-3.5 top-1/2 size-5 -translate-y-1/2 text-ink-500" aria-hidden="true" />
            <input
              id={searchId}
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search topics"
              autoComplete="off"
              // Inside the composer's form: Enter searches, it never posts.
              onKeyDown={(e) => e.key === 'Enter' && e.preventDefault()}
              className="block h-12 w-full rounded-full border border-transparent bg-ink-50 pl-11 pr-4 text-body text-ink-900 outline-none placeholder:text-ink-500 focus:border-brand-300 focus:ring-2 focus:ring-brand-100"
            />
          </div>
          {!query.trim() && yours.length > 0 && (
            <section aria-label="Your topics" className="space-y-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-ink-600">Your topics</h3>
              <div className="grid grid-cols-3 gap-2">{yours.map(tile)}</div>
            </section>
          )}
          <section aria-label="All topics" className="space-y-2">
            <h3 className="text-xs font-bold uppercase tracking-wider text-ink-600">All topics</h3>
            {found.length > 0 ? (
              <div className="grid grid-cols-3 gap-2">{found.map(tile)}</div>
            ) : (
              <p className="text-sm text-ink-600">No topics match “{query.trim()}”.</p>
            )}
          </section>
        </div>
      </Sheet>
    </fieldset>
  )
}

/** Edit button and inline editor for the author's own post. */
export function EditPost({
  post,
  onEdited,
  open: controlled,
  onOpenChange,
}: {
  post: Post
  onEdited: (body: string) => void
  /** Controlled from the card's "···" menu: the editor shows while true, and there is no button of its own. */
  open?: boolean
  onOpenChange?: (open: boolean) => void
}) {
  const api = useAppApi()
  const { meta, available, set } = usePostMeta(post.id)
  const topics = useTopicList()
  const labelOptions = usePostLabelOptions()
  const [own, setOwn] = useState(false)
  const open = controlled ?? own
  const setOpen = (o: boolean) => {
    setOwn(o)
    onOpenChange?.(o)
  }
  const [body, setBody] = useState(post.body)
  const [category, setCategory] = useState<PostCategory>(NO_CATEGORY)
  // The labels as they were when the editor opened (only a change is sent).
  const [before, setBefore] = useState<PostLabels>(NO_LABELS)
  const topic = category.topic
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const textId = useId()
  // Opened from the menu: start from the post as it is now.
  useEffect(() => {
    if (controlled && meta) start()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [controlled])
  function start() {
    setBody(post.body)
    setCategory({ topic: meta?.topic ?? '', labels: NO_LABELS })
    setBefore(NO_LABELS)
    setError(null)
    // The post's own labels, where there are any (null before 20270117000000).
    api.postCreatorLabels(post.id, threeTopicLimit(api)).then(
      (l) => {
        if (!l) return
        setBefore(l)
        setCategory((c) => ({ ...c, labels: l }))
      },
      () => undefined,
    )
  }
  if (!available || !meta || !post.isMine) return null
  const length = [...body.trim()].length
  const over = length > LIMITS.post
  if (!open && controlled !== undefined) return null
  if (!open)
    return (
      <button
        type="button"
        onClick={() => {
          start()
          setOpen(true)
        }}
        aria-label="Edit post"
        className="inline-flex h-9 w-9 items-center justify-center rounded-full text-ink-500 hover:bg-ink-100 hover:text-ink-800"
      >
        <Pencil className="h-[18px] w-[18px]" aria-hidden="true" />
      </button>
    )
  async function save() {
    setBusy(true)
    setError(null)
    try {
      const nextTopic = topic || null
      await api.editPost(post.id, body, nextTopic)
      if (JSON.stringify(category.labels) !== JSON.stringify(before)) {
        try {
          await api.setPostLabels(post.id, category.labels, threeTopicLimit(api))
        } catch (e) {
          if (!(e instanceof AppApiError && (e.code === 'not_available' || e.code === 'post_labels_unavailable'))) throw e
        }
      }
      const label = topics?.find((t) => t.slug === nextTopic)?.label ?? null
      const changed = body.trim() !== post.body || nextTopic !== meta?.topic
      set({ topic: nextTopic, topicLabel: label, ...(changed ? { editedAt: new Date().toISOString() } : {}) })
      onEdited(body.trim())
      setOpen(false)
    } catch (e) {
      setError(e)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="post-editor mt-3 w-full space-y-2" data-testid="post-editor">
      <label htmlFor={textId} className="sr-only">
        Edit your post
      </label>
      <textarea
        id={textId}
        value={body}
        onChange={(e) => setBody(e.target.value)}
        rows={3}
        className="block w-full resize-y rounded-2xl border border-ink-200 bg-white px-4 py-3 text-body leading-relaxed text-ink-900 outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-200"
      />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className={clsx('text-meta tabular-nums', over ? 'font-semibold text-danger' : 'text-ink-500')}>
          {length}/{LIMITS.post}
        </span>
      </div>
      {topics && <SubjectPicker value={category} onChange={setCategory} topics={topics} options={labelOptions} />}
      <p className="text-meta text-ink-600">People will see that this post was edited. Photos can't be changed.</p>
      {error !== null && <ErrorNote error={error} />}
      <div className="flex gap-2">
        <button type="button" disabled={busy || over} onClick={save} className={buttonClass('primary', 'sm')}>
          {busy ? 'Saving…' : 'Save changes'}
        </button>
        <button type="button" disabled={busy} onClick={() => setOpen(false)} className={buttonClass('secondary', 'sm')}>
          Cancel
        </button>
      </div>
    </div>
  )
}

/**
 * Share (SP-UX-001 UX-05, r2): one Share action opening a sheet for sharing
 * outside Splitpost only, each option stating its points exactly as the
 * approved register does (gam2-v1, from the server's schedule):
 *
 *   Share outside Splitpost  the tokenized public-preview link, through the
 *                            device's share sheet (copied where there is none).
 *   Copy link                the same link, channel copy_link.
 *
 * Sharing with your followers is Repost, its own action on the card
 * (RepostButton below), on the same server path as before (app_repost).
 *
 * The link is the public preview (/p/<id>, 20261204000000) with the sharer's
 * referral code (?r=) and, on someone else's post, their share token (?s=,
 * SP-GAM-003), which records the share; the click itself earns nothing. Before
 * the token function exists, or if it fails, the share is recorded after.
 * The confirmation never states a number of people. Points are said only
 * after the server confirms an award (useRecognize).
 */
/** What a verified share earns, and when (never from the click). */
export const SHARE_POINTS_NOTE = 'Sharing earns no points by itself. You earn Connection Points when someone you shared with opens it on Splitpost and engages with the post.'
/** SP-UX-002 (approved copy). */
export const REPOSTED_TOAST = 'Added to your Reposts.'
export const UNREPOSTED_TOAST = 'Repost undone.'


/** The register's UX-05 wording, with the server's figures. Null where the schedule isn't available. */
export function sharePointsText(schedule: PointsScheduleItem[] | null | undefined, cliqueHours?: number | null) {
  const repost = schedule?.find((s) => s.action === 'repost')
  const external = schedule?.find((s) => s.action === 'external_share')
  return {
    followers:
      repost && repost.general > 0
        ? `Earns ${fmtPoints(repost.general)} Connection Points when you share, once per post${repost.clique !== null ? ` (${fmtPoints(repost.clique)} in your Clique after ${fmtPoints(cliqueHours && cliqueHours > 0 ? cliqueHours : 24)} hours)` : ''}${
            repost.dailyLimit !== null ? `, within ${repost.dailyLimit} a day and the daily limits` : ', within the daily limits'
          }.`
        : null,
    outside:
      external && external.general > 0
        ? `Nothing for the share itself. Earns ${fmtPoints(external.general)} Connection Points only when another signed-in member opens it and engages with the post.`
        : null,
    copy:
      external && external.general > 0
        ? `Nothing for copying. Earns ${fmtPoints(external.general)} Connection Points only when another signed-in member opens it and engages with the post.`
        : null,
  }
}
const fmtPoints = (n: number) => n.toLocaleString('en-US')

const COPY_FAILED = Symbol('copy_failed')

type Busy = null | 'outside' | 'copy'

/**
 * Repost (SP-UX-001 r2): its own action again, as in familiar apps. One tap
 * reposts to your followers' Home (app_repost, the server path the Share
 * sheet's "Share with my followers" used); the icon turns cobalt and the
 * button is named "Reposted". Tap again, or Undo in the toast, to take it
 * back (app_unrepost). The server keeps one repost per member per post and
 * awards it once, so undoing and reposting again never adds a second card or
 * a second award. Not on your own posts (the server refuses them): the action
 * stays in its place, unavailable, so the row never shifts. Hidden before the
 * content migration, as Share is.
 */
export function RepostButton({ post }: { post: Post }) {
  const api = useAppApi()
  const recognize = useRecognize()
  const toast = useToast()
  const { meta, available, set } = usePostMeta(post.id)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const reposted = meta?.repostedByMe === true
  const count = meta?.repostCount ?? 0
  const latest = useRef({ reposted, count })
  latest.current = { reposted, count }
  const toggle = useCallback(
    async (to: boolean) => {
      if (busy || !meta) return
      setBusy(true)
      setError(null)
      const before = { repostedByMe: latest.current.reposted, repostCount: latest.current.count }
      if (before.repostedByMe === to) return setBusy(false)
      set({ repostedByMe: to, repostCount: Math.max(0, before.repostCount + (to ? 1 : -1)) })
      try {
        await (to ? api.repost(post.id) : api.unrepost(post.id))
        if (!to) {
          toast({ tone: 'info', title: UNREPOSTED_TOAST })
          return
        }
        toast({ tone: 'success', title: REPOSTED_TOAST, action: { label: 'Undo', onClick: () => void toggleRef.current(false) } })
        // Points only once the server confirms the award: beside the button (UX-41), or in their own toast where it can't float.
        const confirmed = await recognize({ postId: post.id, action: 'repost' }, { silent: true })
        if (confirmed && !confirmed.floated)
          toast(
            confirmed.points > 0
              ? { tone: 'earn', title: confirmed.title, body: confirmed.detail || undefined, points: confirmed.points }
              : { tone: 'info', title: confirmed.title, body: confirmed.detail || undefined },
          )
      } catch (e) {
        set(before)
        setError(e)
      } finally {
        setBusy(false)
      }
    },
    [api, busy, meta, post.id, recognize, set, toast],
  )
  const toggleRef = useRef(toggle)
  toggleRef.current = toggle
  // SP-PRODUCT-003 Package C: while adding takes is on and allowed here, the button opens Repost and React to this.
  const reactionsOn = useReactionsOn()
  const reaction = usePostReaction(post.id)
  const [menu, setMenu] = useState(false)
  const menuRef = useRef<HTMLSpanElement>(null)
  // SP-PRODUCT-004B (take_v2): React to this in the menu opens the same three choices as the card's button.
  const takeFeatures = useFeaturesState()
  const videosOpen = useVideoStatus()?.enabled === true
  const [chooser, setChooser] = useState(false)
  // SP-PRODUCT-004: removing a repost is confirmed in view; reposting (and Undo in its toast) stays one tap.
  const [confirmUnrepost, setConfirmUnrepost] = useState(false)
  const request = (to: boolean) => (to ? void toggle(true) : setConfirmUnrepost(true))
  const unrepostSheet = (
    <ConfirmSheet
      open={confirmUnrepost}
      title="Remove your repost?"
      description={`It will no longer appear for your followers. ${post.author.displayName}'s post isn't affected.`}
      confirmLabel="Remove repost"
      busyLabel="Removing…"
      onConfirm={() => toggle(false)}
      onClose={() => setConfirmUnrepost(false)}
      testId="remove-repost"
    />
  )
  useEffect(() => {
    if (!menu) return
    const close = (e: MouseEvent | KeyboardEvent) => {
      // A sheet opened from the menu is drawn in its own layer: a tap or Escape there is the sheet's, not an outside one.
      if (isInSheet(e.target)) return
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !menuRef.current?.contains(e.target as Node)) setMenu(false)
    }
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', close)
    return () => {
      document.removeEventListener('mousedown', close)
      document.removeEventListener('keydown', close)
    }
  }, [menu])
  if (!available) return null
  if (post.isMine)
    return (
      <span className={clsx(actionClass, 'cursor-default opacity-50 hover:bg-transparent')} title="You can't repost your own post" data-testid="repost-action" data-state="own">
        <Repeat2 className="size-5" aria-hidden="true" />
        {count > 0 && <span className="tabular-nums" aria-hidden="true">{count}</span>}
        <span className="sr-only">{count > 0 ? `${count} ${count === 1 ? 'repost' : 'reposts'}` : 'Reposts'}</span>
      </span>
    )
  const withTake = reactionsOn && reaction?.takeAllowed === true
  if (withTake)
    return (
      <span ref={menuRef} className="relative">
        <button
          type="button"
          disabled={busy || !meta}
          aria-haspopup="menu"
          aria-expanded={menu}
          onClick={() => setMenu((m) => !m)}
          title="Repost or react to this"
          className={clsx(actionClass, 'relative', reposted && 'text-brand-600')}
          data-testid="repost-action"
          data-state={reposted ? 'reposted' : 'not-reposted'}
        >
          <PointsFloat target={{ postId: post.id, action: 'repost' }} />
          <Repeat2 className={clsx('size-5', reposted && 'stroke-[2.6]')} aria-hidden="true" />
          <span className="sr-only">{`${reposted ? 'Reposted' : 'Repost'}${count > 0 ? ', ' : ''}`}</span>
          {count > 0 && (
            <>
              <span className="tabular-nums">{count}</span>
              <span className="sr-only">{count === 1 ? ' repost' : ' reposts'}</span>
            </>
          )}
        </button>
        {menu && (
          <span role="menu" className="absolute bottom-full left-0 z-20 mb-1 flex min-w-48 flex-col rounded-media bg-surface-elevated p-1.5 shadow-sheet ring-1 ring-border" data-testid="repost-menu">
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setMenu(false)
                request(!reposted)
              }}
              className={menuItemClass}
              data-testid="repost-menu-repost"
            >
              <Repeat2 className="size-4" aria-hidden="true" /> {reposted ? 'Undo repost' : 'Repost'}
            </button>
            {takeFeatures?.takeV2 === true ? (
              <button
                type="button"
                role="menuitem"
                aria-haspopup="dialog"
                onClick={() => {
                  setMenu(false)
                  setChooser(true)
                }}
                className={menuItemClass}
                data-testid="repost-menu-take"
              >
                <PenLine className="size-4" aria-hidden="true" /> React to this
              </button>
            ) : (
              <Link to={takePath(post.id)} role="menuitem" onClick={() => setMenu(false)} className={menuItemClass} data-testid="repost-menu-take">
                <PenLine className="size-4" aria-hidden="true" /> React to this
              </Link>
            )}
          </span>
        )}
        <ReactionChooser
          open={chooser}
          onClose={() => setChooser(false)}
          postId={post.id}
          authorName={post.author.displayName}
          media={post.media}
          ways={reactionWays(takeFeatures, videosOpen)}
        />
        {unrepostSheet}
        {error !== null && (
          <span className="sr-only" role="alert">
            {messageFor(error)}
          </span>
        )}
      </span>
    )
  return (
    <>
      <button
        type="button"
        disabled={busy || !meta}
        aria-pressed={reposted}
        onClick={() => request(!reposted)}
        title={reposted ? 'Reposted (tap to undo)' : 'Repost to your followers'}
        className={clsx(actionClass, 'relative', reposted && 'text-brand-600')}
        data-testid="repost-action"
        data-state={reposted ? 'reposted' : 'not-reposted'}
      >
        <PointsFloat target={{ postId: post.id, action: 'repost' }} />
        <Repeat2 className={clsx('size-5', reposted && 'stroke-[2.6]')} aria-hidden="true" />
        {/* Named "Reposted, 2 reposts" or "Repost" (WCAG 2.5.3: the visible count is in the name). */}
        <span className="sr-only">{`${reposted ? 'Reposted' : 'Repost'}${count > 0 ? ', ' : ''}`}</span>
        {count > 0 && (
          <>
            <span className="tabular-nums">{count}</span>
            <span className="sr-only">{count === 1 ? ' repost' : ' reposts'}</span>
          </>
        )}
      </button>
      {unrepostSheet}
      {error !== null && (
        <span className="sr-only" role="alert">
          {messageFor(error)}
        </span>
      )}
    </>
  )
}

export function ShareAction({ post }: { post: Post }) {
  const features = useFeatures()
  const api = useAppApi()
  const recognize = useRecognize()
  const toast = useToast()
  const connection = useConnection()
  const schedule = connection?.schedule
  const { available } = usePostMeta(post.id)
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState<Busy>(null)
  const [error, setError] = useState<unknown>(null)
  const [previewsOff, setPreviewsOff] = useState(false)
  const close = useCallback(() => {
    setOpen(false)
    setError(null)
  }, [])
  // Your own post: say before sharing if only members can open the link.
  useEffect(() => {
    if (!open || !post.isMine) return
    let live = true
    api.publicPreviewsAllowed().then(
      (a) => live && setPreviewsOff(a === false),
      () => undefined,
    )
    return () => {
      live = false
    }
  }, [open, post.isMine, api])
  // Before the content migration the card had no Share (today's behaviour); without public links there is nothing to share outside.
  if (!available || !features.sharing) return null
  // UX-41: no points claims while points are paused.
  const points = post.isMine || connection?.paused ? { followers: null, outside: null, copy: null } : sharePointsText(schedule, connection?.progress?.cliqueMinAgeHours)
  const first = post.author.displayName.split(/\s+/)[0] || post.author.displayName

  /** The tokenized link for this share (null token before the function exists, or on your own post). */
  async function link(channel: 'copy_link' | 'share_sheet') {
    let code: string | null = null
    try {
      code = await api.myReferralCode()
    } catch {
      code = null
    }
    let token: string | null = null
    if (!post.isMine) {
      try {
        token = await api.shareLink(post.id, channel)
      } catch {
        token = null
      }
    }
    const query = new URLSearchParams()
    if (code) query.set('r', code)
    if (token) query.set('s', token)
    const qs = query.toString()
    return { url: `${window.location.origin}/p/${post.id}${qs ? `?${qs}` : ''}`, token }
  }

  function afterShare(token: string | null, channel: 'copy_link' | 'share_sheet') {
    const title = channel === 'copy_link' ? 'Link copied' : 'Link shared'
    if (token) {
      toast({ tone: 'success', title, body: connection?.paused ? undefined : SHARE_POINTS_NOTE })
      return
    }
    toast({ tone: 'success', title })
    void api.recordShare(post.id, channel).then(
      async () => {
        const confirmed = await recognize({ postId: post.id, action: 'external_share' }, { silent: true })
        if (confirmed && confirmed.points > 0) toast({ tone: 'earn', title: confirmed.title, body: confirmed.detail || undefined, points: confirmed.points })
      },
      () => undefined,
    )
  }

  async function copy(url: string) {
    const nav: Navigator | undefined = typeof navigator === 'undefined' ? undefined : navigator
    if (!nav?.clipboard) throw new Error('no clipboard')
    await nav.clipboard.writeText(url)
  }

  async function shareOutside() {
    if (busy) return
    setBusy('outside')
    setError(null)
    const nav: Navigator | undefined = typeof navigator === 'undefined' ? undefined : navigator
    const sheet = !!nav && typeof nav.share === 'function'
    const channel: 'copy_link' | 'share_sheet' = sheet ? 'share_sheet' : 'copy_link'
    try {
      const { url, token } = await link(channel)
      if (sheet) {
        try {
          await nav!.share({ title: `A post by ${post.author.displayName} on Splitpost`, url })
        } catch {
          return // cancelled: nothing was shared
        }
      } else await copy(url)
      setOpen(false)
      afterShare(token, channel)
    } catch {
      setError(COPY_FAILED)
    } finally {
      setBusy(null)
    }
  }

  async function copyLink() {
    if (busy) return
    setBusy('copy')
    setError(null)
    try {
      const { url, token } = await link('copy_link')
      await copy(url)
      setOpen(false)
      afterShare(token, 'copy_link')
    } catch {
      setError(COPY_FAILED)
    } finally {
      setBusy(null)
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        aria-label="Share"
        title="Share"
        className={actionClass}
        data-testid="share-action"
      >
        <ShareIcon className="size-5" aria-hidden="true" />
      </button>
      <Sheet
        open={open}
        onClose={close}
        title={post.isMine ? 'Share your post' : `Share ${first}'s post`}
        description={post.isMine ? 'Your name stays on it wherever it goes.' : `${post.author.displayName} stays credited wherever it goes.`}
      >
        <div className="space-y-3" data-testid="share-sheet">
          {previewsOff && (
            <p role="status" className="rounded-media bg-paper px-3.5 py-2.5 text-meta text-ink-700 ring-1 ring-hairline" data-testid="share-notice">
              You switched public previews off, so only members can open this link. You can switch them back on in{' '}
              <Link to="/app/settings/privacy" className="font-semibold text-brand-700 underline">
                Privacy, sharing and ads
              </Link>
              .
            </p>
          )}
          <ShareOption
              icon={<ExternalLink className="size-5" />}
              title="Share outside Splitpost"
              lede={post.isMine ? 'A link to your post, through your device’s share options.' : null}
              body={points.outside}
              busy={busy === 'outside'}
              disabled={busy !== null}
              onClick={() => void shareOutside()}
              testId="share-outside"
            />
          <ShareOption
              icon={<LinkIcon className="size-5" />}
              title="Copy link"
              lede={post.isMine ? 'A link to your post, to paste anywhere.' : 'A link credited to you.'}
              body={points.copy}
              busy={busy === 'copy'}
              disabled={busy !== null}
              onClick={() => void copyLink()}
              testId="share-copy"
            />
          {!post.isMine && (
            <p className="m-0 flex items-center gap-1.5 text-caption text-sp-muted" data-testid="share-repost-hint">
              <Repeat2 className="size-4 shrink-0" aria-hidden="true" />
              To put it in your followers' Home, use Repost on the post.
            </p>
          )}
          {error === COPY_FAILED ? (
            <Message tone="error">Couldn't copy the link. Try again, or copy it from your browser's address bar after opening the post.</Message>
          ) : (
            error !== null && <ErrorNote error={error} />
          )}
          <button type="button" onClick={close} className={clsx(buttonClass('tint'), 'w-full')}>
            Cancel
          </button>
        </div>
      </Sheet>
    </>
  )
}

function ShareOption({
  icon,
  title,
  lede,
  body,
  busy,
  disabled,
  pressed,
  onClick,
  testId,
}: {
  icon: ReactNode
  title: string
  lede?: string | null
  body: string | null
  busy: boolean
  disabled: boolean
  pressed?: boolean
  onClick: () => void
  testId: string
}) {
  // The preview's .option: a 40px icon well, the title at 15px and one muted 13px line.
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-busy={busy || undefined}
      aria-pressed={pressed}
      data-testid={testId}
      className="grid w-full grid-cols-[auto_minmax(0,1fr)] items-center gap-3 rounded-media border border-hairline bg-transparent px-3.5 py-3 text-left text-sp-ink transition-colors duration-150 ease-out hover:bg-paper disabled:cursor-default disabled:opacity-60"
    >
      <span className={clsx('grid size-10 place-items-center rounded-xl [&_svg]:size-5', pressed ? 'bg-brand-600 text-white' : 'bg-sp-secondary-tint text-brand-600')} aria-hidden="true">
        {icon}
      </span>
      <span className="min-w-0">
        <span className="block text-body font-bold leading-normal">{busy ? `${title}…` : title}</span>
        <span className="block text-meta leading-normal text-sp-muted">
          {lede}
          {lede && body ? ' ' : ''}
          {body && <span data-testid="share-points">{body}</span>}
        </span>
      </span>
    </button>
  )
}

/**
 * Settings: public previews of my posts (20261204000000), on by default since
 * BL-006 (20261222000000). Switching off takes effect at once. Hidden before
 * the migration. Previews also need Splitpost to open them project-wide.
 */
export function PublicPreviewsSetting() {
  const api = useAppApi()
  const [allowed, setAllowed] = useState<boolean | null | undefined>(undefined)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const id = useId()
  useEffect(() => {
    let live = true
    api.publicPreviewsAllowed().then(
      (a) => live && setAllowed(a),
      () => live && setAllowed(null),
    )
    return () => {
      live = false
    }
  }, [api])
  if (allowed === undefined || allowed === null) return null
  async function change(next: boolean) {
    // Shown at once; put back if saving fails.
    const before = allowed
    setAllowed(next)
    setBusy(true)
    setError(null)
    try {
      await api.setPublicPreviews(next)
    } catch (e) {
      setAllowed(before)
      setError(e)
    } finally {
      setBusy(false)
    }
  }
  return (
    <section data-testid="public-previews-setting">
    <Card className="mt-4 p-5">
      <h2 className="font-display text-lg font-bold text-ink-900">Sharing outside Splitpost</h2>
      <p className="mt-2 text-body leading-relaxed text-ink-700">
        Public previews are on unless you switch them off. When you or someone else shares one of your posts outside Splitpost, people who aren't members can open
        the link and see a public preview: the post's text, when it was posted, its topic and your name and username. They never see photos or videos, comments,
        likes or anything about other members, and posts that are deleted, hidden by moderation or under review are never shown. Switch previews off at any time
        and they stop straight away. Splitpost turns previews on for visitors only when the pilot opens to the public.
      </p>
      <label htmlFor={id} className="mt-3 flex items-start gap-3 text-body font-semibold text-ink-900">
        <input id={id} type="checkbox" checked={allowed} disabled={busy} onChange={(e) => void change(e.target.checked)} className="mt-1 h-4 w-4 accent-brand-600" />
        <span>Allow public previews of my posts</span>
      </label>
      <p className="mt-1 pl-7 text-meta text-ink-600">{allowed ? 'On: shared links to your posts show a public preview.' : 'Off: only members can open links to your posts.'}</p>
      {error !== null && <ErrorNote error={error} />}
    </Card>
    </section>
  )
}

/** After joining from a preview, offer to follow the creator the member came for (never automatic). */
export function JoinedForPrompt() {
  const [who, setWho] = useState<{ username: string; displayName: string } | null>(null)
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem('splitpost.join_for')
      const v = raw ? (JSON.parse(raw) as { username?: unknown; displayName?: unknown; at?: unknown }) : null
      if (v && typeof v.username === 'string' && typeof v.displayName === 'string' && typeof v.at === 'number' && Date.now() - v.at < 7 * 86400000) {
        setWho({ username: v.username, displayName: v.displayName })
      }
    } catch {
      setWho(null)
    }
  }, [])
  if (!who) return null
  const dismiss = () => {
    try {
      window.localStorage.removeItem('splitpost.join_for')
    } catch {
      // ignore
    }
    setWho(null)
  }
  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-brand-50 px-4 py-3 ring-1 ring-brand-100" data-testid="joined-for">
      <p className="text-body text-brand-900">
        You came to Splitpost for <strong>{who.displayName}</strong>. Follow them to see their posts on Home.
      </p>
      <div className="flex gap-2">
        <Link to={`/app/u/${who.username}`} onClick={dismiss} className={buttonClass('primary', 'sm')}>
          See {who.displayName}
        </Link>
        <button type="button" onClick={dismiss} className={buttonClass('ghost', 'sm')}>
          Not now
        </button>
      </div>
    </div>
  )
}
